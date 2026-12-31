import {expect,it} from 'vitest'
import {pillars} from './pillars'
import {demo,demoHistory} from './demo'
import {topology} from './network'

it('keeps every sample binding and route inside the demo graph',()=>{
  const {nodes,edges}=demo()
  const ids=new Set(nodes.map(n=>n.id))
  expect(nodes.length).toBe(ids.size)
  for(const p of pillars)for(const section of p.sections)for(const b of section.bindings)expect(ids.has(b.id)).toBe(true)
  for(const edge of edges)expect(ids.has(edge.from)&&ids.has(edge.to)).toBe(true)
  expect(topology(nodes,edges).links.some(l=>l.kind==='route')).toBe(true)
  expect(demoHistory().frames.length).toBeGreaterThan(2)
})
