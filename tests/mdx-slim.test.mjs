import { test } from 'node:test';
import { execFileSync } from 'node:child_process';

function check(code) {
    execFileSync('python3', ['-c', `import runpy\nsimplify = runpy.run_path('scripts/slim-mdx-hans.py')['simplify']\n${code}`], { cwd: process.cwd(), encoding: 'utf8' });
}

test('MDX slimming removes only explicit Traditional Chinese alternatives and controls, retaining markup and links', () => {
    check(`html = '<article class="od"><input type="checkbox" class="od-tc"/><label class="od-tbtn">繁</label><div class="od-s"><span class="zs">软件 &amp; 程序</span><span class="zt">軟體 <b>程式</b><br/>內容</span><a href="entry://program">program</a><div class="od-ex">English example.</div></div></article>'
out, removed = simplify(html)
assert 'class="zt"' not in out and 'od-tbtn' not in out and 'od-tc' not in out
assert '<span class="zs">软件 &amp; 程序</span>' in out
assert '<a href="entry://program">program</a>' in out
assert '<div class="od-ex">English example.</div>' in out
assert removed['zt'] == 1
assert simplify(out)[0] == out
`);
});

test('MDX slimming preserves redirects and ordinary Chinese text and rejects malformed alternate markup', () => {
    check(`for text in ['@@@LINK=go', '<p>繁体中文这个词本身不是应删除的备选节点。</p>', '<p>資料出现在普通释义中也应保留。</p>']:
    assert simplify(text)[0] == text
try:
    simplify('<span class="zt"><b>內容</span>')
except ValueError:
    pass
else:
    raise AssertionError('Malformed alternate markup must fail')
`);
});
