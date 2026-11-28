import { expect, test } from 'bun:test'

function readStyle(name) {
  return Bun.file(new URL(`../app/ui/public/styles/${name}.css`, import.meta.url)).text()
}

test('both card sizes in the workbench use the shared suit palette', async () => {
  const [workbench, tokens, shell] = await Promise.all(['workbench', 'tokens', 'shell'].map(readStyle))
  expect(workbench).toContain('@import "./tokens.css"')
  expect(workbench).toContain('@import "./shell.css"')
  const rules = shell.replace(/\s+/g, '')
  for (const suit of ['spades', 'hearts', 'diamonds', 'clubs']) {
    expect(tokens).toContain(`--clr-${suit}:`)
    for (const size of ['mini', 'tall']) {
      expect(rules).toContain(`.rw-card-${size}[data-suit='${suit[0]}']{background:var(--clr-${suit});`)
    }
  }
})
