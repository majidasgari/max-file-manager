#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <pthread.h>
#include <stdatomic.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>

typedef struct {
  char kind; /* 'F' = file, 'L' = symlink */
  char *src;
  char *dst;
} Task;

static Task *g_tasks = NULL;
static size_t g_count = 0;
static size_t g_cap = 0;
static int g_check_exists = 0;
static int g_threads = 8;

static atomic_size_t g_next_idx = 0;
static atomic_int g_paused = 0;
static atomic_int g_cancelled = 0;
static atomic_uint_fast64_t g_bytes_pending = 0;
static pthread_mutex_t g_out_lock = PTHREAD_MUTEX_INITIALIZER;

static char *unescape_str(const char *s, size_t len) {
  char *out = malloc(len + 1);
  if (!out) return NULL;
  size_t j = 0;
  for (size_t i = 0; i < len; i++) {
    if (s[i] == '\\' && i + 1 < len) {
      char c = s[++i];
      if (c == 'n') out[j++] = '\n';
      else if (c == 'r') out[j++] = '\r';
      else if (c == 't') out[j++] = '\t';
      else out[j++] = c;
    } else {
      out[j++] = s[i];
    }
  }
  out[j] = '\0';
  return out;
}

static void flush_bytes(int force) {
  uint64_t b = atomic_load_explicit(&g_bytes_pending, memory_order_relaxed);
  if (b == 0) return;
  if (!force && b < (512 << 10)) return;
  b = atomic_exchange_explicit(&g_bytes_pending, 0, memory_order_acq_rel);
  if (b > 0) {
    pthread_mutex_lock(&g_out_lock);
    printf("B %llu\n", (unsigned long long)b);
    fflush(stdout);
    pthread_mutex_unlock(&g_out_lock);
  }
}

static void emit_file_done(size_t idx, int overwrote, uint64_t size) {
  flush_bytes(1);
  pthread_mutex_lock(&g_out_lock);
  printf("F %zu %d %llu\n", idx, overwrote ? 1 : 0, (unsigned long long)size);
  fflush(stdout);
  pthread_mutex_unlock(&g_out_lock);
}

static void emit_file_err(size_t idx, const char *msg) {
  pthread_mutex_lock(&g_out_lock);
  printf("E %zu %s\n", idx, msg);
  fflush(stdout);
  pthread_mutex_unlock(&g_out_lock);
}

static void wait_if_paused(void) {
  while (atomic_load_explicit(&g_paused, memory_order_relaxed) &&
         !atomic_load_explicit(&g_cancelled, memory_order_relaxed)) {
    struct timespec ts = {0, 50 * 1000 * 1000};
    nanosleep(&ts, NULL);
  }
}

static int copy_one_file(size_t idx, const Task *t) {
  struct stat st_dst;
  int replaced = 0;
  if (g_check_exists && lstat(t->dst, &st_dst) == 0) {
    replaced = 1;
  }

  int sfd = open(t->src, O_RDONLY);
  if (sfd < 0) {
    emit_file_err(idx, strerror(errno));
    return -1;
  }
  struct stat st;
  if (fstat(sfd, &st) < 0) {
    int e = errno;
    close(sfd);
    emit_file_err(idx, strerror(e));
    return -1;
  }

  int dfd = open(t->dst, O_WRONLY | O_CREAT | O_TRUNC, (st.st_mode & 0777) | 0200);
  if (dfd < 0) {
    int e = errno;
    close(sfd);
    emit_file_err(idx, strerror(e));
    return -1;
  }

  uint64_t total = (uint64_t)st.st_size;
  uint64_t copied = 0;
  int use_cfr = 1;
  char *buf = NULL;
  const size_t CHUNK = 1 << 20;

  while (copied < total) {
    wait_if_paused();
    if (atomic_load_explicit(&g_cancelled, memory_order_relaxed)) {
      free(buf);
      close(sfd);
      close(dfd);
      unlink(t->dst);
      return -1;
    }

    size_t want = (total - copied) > CHUNK ? CHUNK : (size_t)(total - copied);
    ssize_t n = -1;
    if (use_cfr) {
      n = copy_file_range(sfd, NULL, dfd, NULL, want, 0);
      if (n < 0 && (errno == EXDEV || errno == ENOSYS || errno == EINVAL || errno == EOPNOTSUPP)) {
        use_cfr = 0;
      }
    }
    if (!use_cfr) {
      if (!buf) {
        buf = malloc(CHUNK);
        if (!buf) {
          close(sfd);
          close(dfd);
          unlink(t->dst);
          emit_file_err(idx, "out of memory");
          return -1;
        }
      }
      n = read(sfd, buf, want);
      if (n > 0) {
        size_t off = 0;
        while (off < (size_t)n) {
          ssize_t w = write(dfd, buf + off, (size_t)n - off);
          if (w < 0) {
            if (errno == EINTR) continue;
            int e = errno;
            free(buf);
            close(sfd);
            close(dfd);
            unlink(t->dst);
            emit_file_err(idx, strerror(e));
            return -1;
          }
          off += (size_t)w;
        }
      }
    }
    if (n < 0) {
      if (errno == EINTR) continue;
      int e = errno;
      free(buf);
      close(sfd);
      close(dfd);
      unlink(t->dst);
      emit_file_err(idx, strerror(e));
      return -1;
    }
    if (n == 0) break;
    copied += (uint64_t)n;
    atomic_fetch_add_explicit(&g_bytes_pending, (uint64_t)n, memory_order_relaxed);
    flush_bytes(0);
  }

  free(buf);
  struct timespec times[2] = {st.st_atim, st.st_mtim};
  futimens(dfd, times);
  fchmod(dfd, st.st_mode & 07777);
  close(sfd);
  close(dfd);

  emit_file_done(idx, replaced, total);
  return 0;
}

static int copy_one_symlink(size_t idx, const Task *t) {
  char linkbuf[4096];
  ssize_t n = readlink(t->src, linkbuf, sizeof(linkbuf) - 1);
  if (n < 0) {
    emit_file_err(idx, strerror(errno));
    return -1;
  }
  linkbuf[n] = '\0';
  if (symlink(linkbuf, t->dst) < 0) {
    emit_file_err(idx, strerror(errno));
    return -1;
  }
  emit_file_done(idx, 0, 0);
  return 0;
}

static void *worker_thread(void *arg) {
  (void)arg;
  while (1) {
    wait_if_paused();
    if (atomic_load_explicit(&g_cancelled, memory_order_relaxed)) break;
    size_t idx = atomic_fetch_add_explicit(&g_next_idx, 1, memory_order_relaxed);
    if (idx >= g_count) break;
    const Task *t = &g_tasks[idx];
    if (t->kind == 'L') {
      copy_one_symlink(idx, t);
    } else {
      copy_one_file(idx, t);
    }
  }
  return NULL;
}

static void *control_thread(void *arg) {
  (void)arg;
  char line[64];
  while (fgets(line, sizeof(line), stdin) != NULL) {
    if (line[0] == 'P') atomic_store_explicit(&g_paused, 1, memory_order_relaxed);
    else if (line[0] == 'R') atomic_store_explicit(&g_paused, 0, memory_order_relaxed);
    else if (line[0] == 'C') {
      atomic_store_explicit(&g_cancelled, 1, memory_order_relaxed);
      break;
    }
  }
  return NULL;
}

int main(int argc, char **argv) {
  for (int i = 1; i < argc; i++) {
    if (strcmp(argv[i], "--threads") == 0 && i + 1 < argc) {
      g_threads = atoi(argv[++i]);
      if (g_threads < 1) g_threads = 1;
      if (g_threads > 32) g_threads = 32;
    } else if (strcmp(argv[i], "--check-exists") == 0) {
      g_check_exists = 1;
    }
  }

  char *line = NULL;
  size_t line_cap = 0;
  ssize_t line_len;
  while ((line_len = getline(&line, &line_cap, stdin)) > 0) {
    while (line_len > 0 && (line[line_len - 1] == '\n' || line[line_len - 1] == '\r')) {
      line[--line_len] = '\0';
    }
    if (strcmp(line, "GO") == 0) break;
    if (line_len < 4) continue;
    char kind = line[0];
    if (line[1] != '\t') continue;
    char *tab2 = strchr(line + 2, '\t');
    if (!tab2) continue;
    char *src = unescape_str(line + 2, (size_t)(tab2 - (line + 2)));
    char *dst = unescape_str(tab2 + 1, (size_t)(line + line_len - (tab2 + 1)));
    if (!src || !dst) {
      free(src);
      free(dst);
      continue;
    }
    if (g_count == g_cap) {
      g_cap = g_cap ? g_cap * 2 : 256;
      g_tasks = realloc(g_tasks, g_cap * sizeof(Task));
    }
    g_tasks[g_count++] = (Task){kind, src, dst};
  }
  free(line);

  if (g_count > 0) {
    pthread_t ctl_thr;
    pthread_create(&ctl_thr, NULL, control_thread, NULL);

    int nthreads = g_threads;
    if ((size_t)nthreads > g_count) nthreads = (int)g_count;
    pthread_t *workers = malloc((size_t)nthreads * sizeof(pthread_t));
    for (int i = 0; i < nthreads; i++) {
      pthread_create(&workers[i], NULL, worker_thread, NULL);
    }
    for (int i = 0; i < nthreads; i++) {
      pthread_join(workers[i], NULL);
    }
    free(workers);
    flush_bytes(1);
    pthread_cancel(ctl_thr);
    pthread_join(ctl_thr, NULL);
  }

  pthread_mutex_lock(&g_out_lock);
  printf("D\n");
  fflush(stdout);
  pthread_mutex_unlock(&g_out_lock);

  for (size_t i = 0; i < g_count; i++) {
    free(g_tasks[i].src);
    free(g_tasks[i].dst);
  }
  free(g_tasks);
  return 0;
}
