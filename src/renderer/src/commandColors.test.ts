import assert from 'node:assert/strict'
import test from 'node:test'
import { COMMANDS } from './commands.ts'
import { CMD_COLOR } from './commandColors.ts'

/**
 * The toolbar paints every glyph from this table, so a command added without a colour would show
 * up as an untinted line icon in a row of coloured ones. Keep the two lists in lockstep.
 */
test('every command has a toolbar colour and no colour is orphaned', () => {
  const ids = COMMANDS.map((c) => c.id)
  assert.deepEqual(Object.keys(CMD_COLOR).sort(), [...ids].sort())
  for (const id of ids) assert.match(CMD_COLOR[id], /^var\(--tb-[a-z]+\)$/, id)
})
