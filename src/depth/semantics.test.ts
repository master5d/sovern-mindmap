import { describe, expect, it } from 'vitest'
import { metacodes } from '../shared/metacodes'
import { parseKnowledge, projectFacts, sample, type Fact } from './knowledge'
import { aliases, classify, resetFacet, sliceFacts } from './semantics'

const note:Fact = {id:'n',project:'project:one',kind:'note',source:'notes.md',line:2,title:'Note',excerpt:''}
describe('semantic projection',()=>{
  it('normalizes all input terms to a single typed dimension',()=>{
    expect(Object.keys(aliases)).toHaveLength(48)
    for(const [label,[axis,value]] of Object.entries(aliases)) {
      expect(metacodes[axis]).toContain(value)
      const r=classify({...note,kind:axis==='status'?'task':'note',labels:[label],related:['project:two']})
      expect(r[axis],label).toBe(value)
    }
  })
  it('never invents support, approval or operational evidence',()=>{
    expect(classify({...note,labels:['pro']})).toMatchObject({role:'argument',relation:'unknown'})
    expect(classify({...note,labels:['con'],related:[note.project]}).relation).toBe('unknown')
    expect(classify({...note,labels:['reference'],related:['project:two'],source:''})).toMatchObject({relation:'unknown',evidence:'unknown'})
    expect(classify({...note,excerpt:'Template: approved | draft',labels:['closed']})).toMatchObject({status:'unknown',role:'unclassified'})
    expect(classify({...note,excerpt:'| работает |'})).toMatchObject({status:'reported_working',evidence:'documented',relation:'unknown'})
    expect(classify({...note,excerpt:'| спека |'}).status).toBe('specified')
    expect(classify({...note,excerpt:'| не работает |'}).status).toBe('unknown')
    expect(classify({...note,kind:'principle',draft:true}).status).toBe('draft')
    expect(classify({...note,labels:['open issue','question']}).status).toBe('open')
    expect(classify({...note,kind:'intake',open:false})).toMatchObject({status:'unknown',role:'unclassified'})
    expect(()=>parseKnowledge({gaps:[],records:[{...note,labels:[1] as unknown as string[]}]})).toThrow()
  })
  it('filters without changing context, source identity, coverage or underlying graph',()=>{
    const input=projectFacts('context','project:atlas',sample,[])
    const filtered=sliceFacts(input,{dimension:'evidence',value:'proposed'})
    expect(filtered.counts).toEqual({documented:1,proposed:1})
    expect(filtered.records).toHaveLength(1)
    expect(filtered.records[0]).toBe(sample.records[2])
    expect(filtered.ids).toEqual(new Set(['project:atlas']))
    expect(filtered.coverage).toBe(input.coverage)
    expect(sliceFacts(input,resetFacet).records).toEqual(input.records)
    expect(sliceFacts(input,{dimension:'evidence',value:'verified'}).records).toHaveLength(0)
  })
})
