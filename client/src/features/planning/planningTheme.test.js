import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// The stylesheets, read as text: jsdom does not apply imported CSS, so these checks are structural. The rendered result
// in both themes is checked with the screenshot harness.
const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const DARK = ':root[style*="color-scheme: dark"]'

// Top-level rules only; @media and @container blocks are skipped (they set no colours).
function rules(text) {
  const out = []
  let depth = 0, start = 0, selector = ''
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '{') {
      if (depth === 0) { selector = text.slice(start, i).trim(); start = i + 1 }
      depth++
    } else if (text[i] === ';' && depth === 0) {
      start = i + 1 // a statement such as @import, not part of the next rule's selector
    } else if (text[i] === '}') {
      depth--
      if (depth === 0) {
        if (!selector.startsWith('@')) out.push({ selector, body: text.slice(start, i) })
        start = i + 1
      }
    }
  }
  return out
}
const splitList = (list) => {
  const parts = []
  let depth = 0, from = 0
  for (let i = 0; i < list.length; i++) {
    if ('(['.includes(list[i])) depth++
    else if (')]'.includes(list[i])) depth--
    else if (list[i] === ',' && depth === 0) { parts.push(list.slice(from, i).trim()); from = i + 1 }
  }
  return [...parts, list.slice(from).trim()].filter(Boolean)
}
// One selector per entry; ":is(a, b)" on its own counts as a and b, and a data-source value as any data-source.
const selectors = (list) => splitList(list).flatMap((item) => {
  const whole = /^:is\((.*)\)$/.exec(item)
  return whole && !/\)./.test(item.slice(4, -1)) ? splitList(whole[1]) : [item]
}).map((item) => item.replace(/\[data-source="[^"]*"\]/g, '[data-source]').replace(/\s+/g, ' '))
const declarations = (body) => body.split(';').map((item) => item.trim()).filter(Boolean)
  .map((item) => ({ property: item.slice(0, item.indexOf(':')).trim(), value: item.slice(item.indexOf(':') + 1).trim() }))
// A colour written into the rule itself, not a Fluent token (with or without a fallback).
const literal = (value) => /#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(/i.test(value.replace(/var\([^()]*(\([^()]*\)[^()]*)*\)/g, ''))
const group = (property) => property.startsWith('border') ? 'border' : property.startsWith('background') ? 'background' : property

const darkRules = (all) => all.filter(({ selector }) => selector.startsWith(DARK))
  .map(({ selector, body }) => ({ selectors: selectors(splitList(selector).map((item) => item.slice(DARK.length).trim()).join(', ')),
    groups: declarations(body).map(({ property }) => group(property)) }))

const SHEETS = [
  // Theme-neutral by design: white at 55% on the blue header, and the card accents (mid-tones that read on both themes).
  { name: 'My Plan (planning.css)', path: './planning.css', checks: 30, darkRules: 20,
    neutral: [['.planning-page .page-hero-aside > .planning-primary-action', 'border'], ['--event-accent']] },
  { name: 'My tasks, Microsoft To Do (MicrosoftToDo.css)', path: '../../components/MicrosoftToDo.css', checks: 1, darkRules: 1, neutral: [] },
]

describe.each(SHEETS)('$name dark theme (F-26)', ({ path, checks, darkRules: minimum, neutral }) => {
  const all = rules(read(path))
  const dark = darkRules(all)

  it('gives every fixed light colour a dark value for the same selector and property', () => {
    const missing = []
    let checked = 0
    for (const { selector, body } of all.filter((rule) => !rule.selector.startsWith(DARK))) {
      for (const { property, value } of declarations(body).filter((item) => literal(item.value))) {
        for (const one of selectors(selector)) {
          if (neutral.some(([sel, prop]) => (prop ? sel === one && prop === group(property) : sel === property))) continue
          checked++
          if (!dark.some((rule) => rule.selectors.includes(one) && rule.groups.includes(group(property)))) missing.push(`${one} { ${property}: ${value} }`)
        }
      }
    }
    expect(checked).toBeGreaterThan(checks - 1)
    expect(missing).toEqual([])
  })

  it('takes its dark values from Fluent tokens only', () => {
    const literals = all.filter(({ selector }) => selector.startsWith(DARK))
      .flatMap(({ selector, body }) => declarations(body).filter(({ value }) => literal(value)).map(({ property }) => selector + ' ' + property))
    expect(dark.length).toBeGreaterThan(minimum - 1)
    expect(literals).toEqual([])
  })
})

describe('Overlap "+ more" pill in the week and day views', () => {
  it('keeps its own height and position instead of FullCalendar\'s squeezed, sticky pill', () => {
    const pill = rules(read('./planning.css')).find(({ selector }) => selector === '.planning-calendar-grid[data-view^="timeGrid"] .planning-more-events > div')
    expect(pill).toBeDefined()
    expect(declarations(pill.body)).toEqual(expect.arrayContaining([
      { property: 'position', value: 'relative !important' },
      { property: 'flex-shrink', value: '0' },
    ]))
  })
})
