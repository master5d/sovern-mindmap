export interface Binding {
  id: string
  reason: string
  source: string
}

export interface Pillar {
  name: string
  source: string
  revision: string
  status: string
  description: string
  sections: { title: string; summary: string; bindings: Binding[] }[]
}

export const pillars: Pillar[] = [
  {name:'Intent',source:'Demo',revision:'v1',status:'Sample',description:'Make local exploration accessible.',
    sections:[{title:'Explore',summary:'Explore a sample project graph.',bindings:[{id:'project:canvas',reason:'Map interface',source:'Demo'}]}]},
  {name:'Principles',source:'Demo',revision:'v1',status:'Sample',description:'Use repeatable local experiments.',
    sections:[{title:'Render',summary:'Separate rendering from storage.',bindings:[{id:'machine:compute-1',reason:'Compute capacity',source:'Demo'}]}]},
  {name:'Roadmap',source:'Demo',revision:'v1',status:'Draft',description:'Future experiments.',sections:[]},
]
