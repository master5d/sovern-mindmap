import { expect, it } from 'vitest'
import { additions, boundProfiles, exampleEvents, parseEvents, projectSignal, routeForSwitch } from './events'
import { pillars } from './pillars'
import { demo } from './demo'

const ids = new Set(demo().nodes.filter(n => n.layer === 2).map(n => n.id))
const sample = exampleEvents()
const now = sample.at
const day = 86400

it('rejects stale sources and keeps missing observations distinct from idle projects', () => {
  expect(() => parseEvents(sample, ids, now + 121)).toThrow()
  expect(() => parseEvents({at: now + 50}, ids, now)).toThrow()
  const events = parseEvents({at: now, agents: null, git: {
    'project:atlas': [now - 1, now - 2, now - 1],
    'project:library': [now - 31 * day], 'project:canvas': [now + 1],
    'project:unknown': [now],
  }}, ids, now)
  expect(events.agents).toBeNull()
  expect(events.git['project:atlas']).toEqual([now - 2, now - 1, now - 1])
  expect(events.git['project:unknown']).toBeUndefined()
  expect(projectSignal(events, 'project:atlas').recent).toBe(true)
  expect(projectSignal(events, 'project:library').opacity).toBeCloseTo(.48)
  expect(projectSignal(events, 'project:canvas')).toEqual({age:undefined,opacity:1,recent:false})
})

it('limits presence to current known projects with a fresh heartbeat', () => {
  const session = sample.agents![0]
  const events = parseEvents({...sample, agents: [
    session, {...session,seen:now - 181}, {...session,project:'project:unknown'},
  ]},ids,now)
  expect(events.agents).toEqual([session])
  expect(parseEvents({...sample,at:now + 121},ids,now + 121).interactions).toEqual([])
})

it('draws switches only along recorded dependency geometry and respects direction', () => {
  const move = sample.interactions[0]
  const edge = {from: move.from, to: move.to, kind:'uses',source:'test'}
  expect(routeForSwitch(move, [])).toBeNull()
  expect(routeForSwitch(move, [{...edge,kind:'mention'}])).toBeNull()
  expect(routeForSwitch(move, [edge])).toEqual({index:0,reverse:false})
  expect(routeForSwitch({...move,from:move.to,to:move.from}, [edge])).toEqual({index:0,reverse:true})
})

it('attaches a pillar profile only with an explicit binding', () => {
  expect(boundProfiles('project:canvas', pillars)).toEqual([0])
  expect(boundProfiles('project:canvas-tools', pillars)).toEqual([])
  expect(boundProfiles('project:atlas', pillars)).toEqual([])
})

it('blooms only when history is extended, including same-second commits', () => {
  expect(additions(undefined, [1])).toBe(false)
  expect(additions([1,2], [1,2])).toBe(false)
  expect(additions([1,2], [1,2,2])).toBe(true)
  expect(additions([1,2], [1,3,4])).toBe(false)
})
