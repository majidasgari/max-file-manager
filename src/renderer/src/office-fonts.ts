/**
 * System fonts for the DOCX engine.
 *
 * The engine only shapes with the bytes a resolver hands it; `packagedFonts()` carries a few
 * metric-compatible Latin faces and knows nothing about the machine's own fonts. This resolver
 * answers the faces a document actually names with the installed files, and advertises every
 * installed family so the font picker can offer them. Main picks the file and reads it; the
 * renderer never sees a path.
 */
import {
  defineFontResolver,
  type FontFaceRequest,
  type FontResolutionRequest,
  type FontSource
} from '@docx-editor.dev/core'
import { api } from './api'

const TTL = 60_000
let cached: { at: number; families: string[] } | null = null

export async function systemFontFamilies(): Promise<string[]> {
  if (cached && Date.now() - cached.at < TTL) return cached.families
  const families = await api.office.fontFamilies().catch(() => [])
  cached = { at: Date.now(), families }
  return families
}

const faceKey = (face: FontFaceRequest): string =>
  `${face.family.trim().toLowerCase()}|${face.weight}|${face.style}`

/**
 * Asks for the installed face when a document (or the font picker) names a family the machine
 * actually has. Missing families stay unanswered, so the packaged substitutes behind this
 * origin still cover Calibri, Cambria and the other Word defaults.
 */
export const systemFonts = defineFontResolver(
  async (request: FontResolutionRequest) => {
    if (request.signal?.aborted) throw request.signal.reason
    const installed = await systemFontFamilies()
    const have = new Set(installed.map((family) => family.trim().toLowerCase()))
    const resolved = new Set((request.resolvedFaces ?? []).map(faceKey))
    const faces: readonly FontFaceRequest[] = request.faces?.length
      ? request.faces
      : request.families.map((family) => ({ family, weight: 400, style: 'normal' }))
    const sources: FontSource[] = []
    const seen = new Set<string>()
    for (const face of faces) {
      const key = faceKey(face)
      if (resolved.has(key) || seen.has(key)) continue
      if (!have.has(face.family.trim().toLowerCase())) continue
      seen.add(key)
      const result = await api.office
        .fontFace(face.family, face.weight, face.style)
        .catch(() => null)
      if (!result || !('bytes' in result)) continue
      sources.push({
        request: face,
        id: `system:${key}`,
        bytes: result.bytes,
        hash: result.hash,
        faceIndex: 0
      })
    }
    return { sources, supportedFamilies: installed }
  }
)
