import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { SourcePreview } from './SourcePreview'

it('uses offline examples and renders indexed code only as text until selection changes', async () => {
  const fetch = vi.fn().mockResolvedValueOnce({
    ok: true,
    json: async () => ({ start: 1, lines: ['<img src=x>'], line: 1, total: 1 }),
  }).mockResolvedValue({ok:false})
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', fetch)
  const div = document.createElement('div')
  const root = createRoot(div)
  const render = (local: boolean, path = 'src/main.ts') => act(async () => {
    root.render(<SourcePreview local={local} project="project:canvas" path={path} />)
  })
  try {
    await render(false)
    expect(div.textContent).toContain('import')
    expect(fetch).not.toHaveBeenCalled()
    await render(true)
    expect(fetch).toHaveBeenCalledWith('/api/lab-source', expect.objectContaining({
      method: 'POST', cache: 'no-store', mode: 'same-origin',
      headers: expect.objectContaining({'X-Lab-View':'1'}),
      body: JSON.stringify({project:'project:canvas',path:'src/main.ts',line:1}),
    }))
    expect(div.querySelector('img')).toBeNull()
    expect(div.querySelector('[aria-current]')?.textContent).toContain('<img src=x>')
    await render(true, 'src/lib/utils.ts')
    expect(div.querySelector('code')).toBeNull()
    expect(div.textContent).toContain('недоступен')
  } finally {
    act(() => root.unmount())
    vi.unstubAllGlobals()
  }
})
