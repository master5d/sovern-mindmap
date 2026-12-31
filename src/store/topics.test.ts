import { beforeEach, expect, it } from 'vitest'
import { canvasCodes, codeSets, matchesTopic, resolveCode } from '../shared/canvasCodes'
import { getChildren, getParent } from '../utils/tree'
import { selectOutlineRows } from '../utils/outline'
import { useWorkflowStore as store } from './useWorkflowStore'
import { aliases } from '../depth/semantics'

beforeEach(()=>{
  store.setState({nodes:[],edges:[],viewMode:'mindmap',isEditing:false,selectedNodeId:null,collapsedIds:[]})
  store.temporal.getState().clear()
  store.temporal.getState().resume()
})

it('retains every original term across lenses and task-oriented sets',()=>{
  expect([...canvasCodes].sort()).toEqual(Object.keys(aliases).sort())
  const {all,...sets}=codeSets
  expect(new Set(Object.values(sets).flat())).toEqual(new Set(all))
  for(const code of canvasCodes) {
    expect(resolveCode(code+': test')).toEqual({label:'test',metacode:code})
    expect(matchesTopic('Test',code,code+':te')).toBe(true)
  }
  expect(resolveCode('idea: text','question','task')).toEqual({metacode:'question',label:'text'})
  expect(resolveCode('text',undefined,'task').metacode).toBe('task')
  expect(resolveCode('https://example.org').label).toBe('https://example.org')
  expect(()=>resolveCode('text','typo')).toThrow()
  expect(()=>resolveCode('idea:')).toThrow()
})

it('keeps named relations outside the hierarchy and preserves positions and undo',()=>{
  const {addTopic,setSynapse,updateNodeData,deleteNodeCascade,setViewMode}=store.getState()
  const a=addTopic('Risk','con',{x:15,y:25})
  const b=addTopic('Proposal','idea',{x:515,y:25})
  updateNodeData(b,{budget:200})
  setSynapse({id:'link',source:a,target:b,label:'argues against',data:{direction:'from-to'}})
  store.temporal.getState().undo()
  expect(store.getState().edges).toHaveLength(0)
  store.temporal.getState().redo()
  const {edges}=store.getState()
  expect(getParent(b,edges)).toBeUndefined()
  expect(getChildren(a,edges)).toEqual([])
  expect(selectOutlineRows(store.getState()).every(r=>r.isRoot)).toBe(true)
  setViewMode('mindmap')
  expect(store.getState().nodes[1].position.x).toBe(515)
  updateNodeData(a,{metacode:'question'})
  expect(store.getState().nodes[0].data.rollupBudget??0).toBe(0)
  store.temporal.getState().undo()
  expect(store.getState().nodes[0].data.metacode).toBe('con')
  expect(()=>setSynapse({...edges[0],target:'missing'})).toThrow()
  deleteNodeCascade(a)
  expect(store.getState().nodes.map(n=>n.id)).toEqual([b])
  expect(store.getState().edges).toHaveLength(0)
})
