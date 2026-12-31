import { describe,expect,it } from 'vitest'
import { projectFacts, parseKnowledge, sample } from './knowledge'

describe('evidence projections',()=>{
  const a='project:atlas', b='project:library', c='project:canvas'
  const link=(from:string,to:string,kind='uses')=>({from,to,kind,source:'main.ts:1'})
  it('keeps references in scope without inventing operational dependencies',()=>{
    const projection=projectFacts('decisions',a,sample,[])
    expect(projection.records.map(r=>r.id)).toEqual(['demo-decision'])
    expect(projection.ids).toEqual(new Set([a,b]))
    expect(projectFacts('impact',a,sample,[]).records).toHaveLength(0)
  })
  it('restricts impact to transitively reachable consumers, excluding mentions and root cycles',()=>{
    const edges=[link(b,a),link(c,b),link(a,c),link('project:else',a,'mention')]
    expect(projectFacts('impact',a,undefined,edges).ids).toEqual(new Set([b,c]))
    expect(projectFacts('impact',a,undefined,edges).records.map(r=>r.edge)).toEqual(edges.slice(0,2))
  })
  it('requires open status and distinguishes empty results from incomplete coverage',()=>{
    const records=sample.records.flatMap(r=>[r,{...r,id:r.id+'-closed',open:false}])
    for(const lens of ['tasks','intake'] as const)
      expect(projectFacts(lens,undefined,{records,gaps:[]},[]).records).toHaveLength(1)
    expect(projectFacts('conflicts',a,sample,[]).coverage).toBe('partial')
    expect(projectFacts('decisions',a,null,[]).coverage).toBe('unavailable')
    expect(projectFacts('context',a,undefined,[]).coverage).toBe('loading')
    expect(()=>parseKnowledge({...sample,records:[{...records[0],related:[1 as unknown as string]}]})).toThrow()
  })
  it('anchors the rolling week to the event snapshot',()=>{
    const at=1000000
    const result=projectFacts('week',a,undefined,[],{at,agents:null,interactions:[],
      git:{[a]:[at-604800,at-604799,at,at+1],[b]:[at]}})
    expect(result.records[0].id).toBe('week-'+a)
    expect(result.records.map(r=>r.title)).toEqual(['atlas · коммитов: 2'])
  })
})
