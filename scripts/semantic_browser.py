"""Exercise the CLI and the editor on two disposable file-backed boards."""
import json
import os
import subprocess
import tempfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from browser_engine import launch

# The helper uses an isolated loopback port and exits on stdin EOF.
SERVER = """
import { createServer } from 'vite'
const server=await createServer({server:{port:14862,strictPort:true,open:false},logLevel:'error'})
await server.listen()
console.log('READY '+server.resolvedUrls.local[0])
process.stdin.resume()
process.stdin.on('end',async()=>{await server.close();process.exit(0)})
"""


def check(browser, url, board, env):
    def cli(*args):
        run = subprocess.run(['node', 'dist-mcp/mcp/cli.js', *args],
                             check=True, capture_output=True, timeout=30, env=env)
        return json.loads(run.stdout)

    def command(*args):
        return cli(*args, '--board', str(board))

    def write(*args):
        return command(*args, '--revision', command('read')['revision'])

    page = browser.new_page(viewport={'width': 1366, 'height': 800})
    page.set_default_timeout(30000)
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(url, wait_until='domcontentloaded', timeout=50000)
    expect(page.get_by_text('Local CLI', exact=True)).to_be_visible()
    expect(page.locator('.topic-badge')).to_have_count(0)
    for topic, title, x, y in [
        ('q','question:Какая идея?',350,0), ('a','idea:Первая',50,220),
        ('b','idea:Вторая',650,220), ('c','con:Стоимость',650,470)
    ]:
        write('create','--id',topic,'--label',title,'--x',str(x),'--y',str(y))
    write('link','--id','oppose','--from','c','--to','b','--direction','from-to','--label','против')
    badges = page.locator('.topic-badge')
    expect(badges).to_have_count(4)
    expect(page.locator('.react-flow__edge')).to_have_count(1)
    command('filter','idea:')
    expect(badges).to_have_count(2)
    assert len(command('search','idea:')['result']) == 2
    command('filter','--clear')
    expect(badges).to_have_count(4)
    page.reload(wait_until='domcontentloaded')
    expect(badges).to_have_count(4)
    expect(page.locator('.react-flow__edge')).to_have_count(1)
    line = page.locator('.react-flow__edge-synapse .react-flow__edge-path')
    expect(line).to_be_attached()
    page.wait_for_function('''() => {
      const path = document.querySelector('.react-flow__edge-synapse .react-flow__edge-path')
      return path && path.getPointAtLength(0).y > path.getPointAtLength(path.getTotalLength()).y
    }''')
    graph = command('read')['canvas']
    assert [(n['x'], n['y']) for n in graph['nodes']] == [(350,0),(50,220),(650,220),(650,470)]
    assert [(e['fromNode'],e['toNode']) for e in graph['edges']] == [('c','b')]
    source = next(b['id'] for b in cli('boards')['boards'] if b['name']==board.name)
    target = board.with_name('second.canvas')
    snapshot = cli('read','--board',str(target))
    cli('place','--board',str(target),'--source-board',source,'--source-node','b',
        '--revision',snapshot['revision'],'--id','ref','--x','20','--y','40')
    ref = cli('read','--board',str(target))['canvas']['nodes'][0]
    assert ref['metadata']['sovern:origin']=={'board':source,'node':'b'}
    assert ref['text']=='Вторая' and ref['x']==20 and command('read')['canvas']==graph
    assert not errors,errors
    print('Agent edits, visible filtering, reload, synapse and placement OK',flush=True)
    page.close()


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as folder, sync_playwright() as api:
        board = Path(folder)/'first.canvas'
        target = board.with_name('second.canvas')
        env = dict(os.environ, SOVRN_AGENT_BOARD=str(board), SOVERN_BOARDS=f'{board};{target}')
        for channel in ['chrome','camoufox']:
            for path in [board,target]:
                path.write_text('{"nodes":[],"edges":[]}',encoding='utf8')
            with launch(api,channel) as browser:
                with subprocess.Popen(['node','--input-type=module','-e',SERVER],env=env,
                                      stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True) as server:
                    try:
                        for line in server.stdout:
                            if line.startswith('READY '):
                                check(browser,line.strip()[6:],board,env)
                                break
                        else:
                            raise RuntimeError('Agent board failed to start')
                    finally:
                        server.stdin.close()
                        server.wait(timeout=30)
