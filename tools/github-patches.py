"""Apply the GitHub-version changes to index.html (run after copying in a new index.html from the Claude version).

Smart reading here uses Google Gemini through Firebase AI Logic (see firebase-adapter.js) and is the default.
The free on-phone reader stays available and takes over automatically if Gemini can't be reached.
Usage: python3 tools/github-patches.py index.html
"""
import re, sys

path = sys.argv[1] if len(sys.argv) > 1 else 'index.html'
s = open(path, encoding='utf-8').read()

def sub(old, new, count=1):
    global s
    n = s.count(old)
    if n == 0:
        if new in s:
            return  # already applied
        sys.exit('patch target not found: ' + old[:70])
    if count and n != count:
        sys.exit('expected %d match(es), found %d: %s' % (count, n, old[:70]))
    s = s.replace(old, new)

# 1. Wording: Smart reading is Gemini here, not Claude.
sub('<option value="smart">Smart · Claude AI</option>', '<option value="smart">Smart · Gemini (Google)</option>')
for old, new in [('Smart (Claude AI)', 'Smart (Gemini)'), ('Claude is reading', 'Gemini is reading')]:
    s = s.replace(old, new)

# 2. Smart is the default (new storage key so earlier "free" choices don't stick).
sub("let readMode='free',readZh=false;try{readMode=localStorage.getItem('readMode')||'free';",
    "let readMode='smart',readZh=false;try{readMode=localStorage.getItem('readModeG')||'smart';")
sub("localStorage.setItem('readMode',m)", "localStorage.setItem('readModeG',m)")

# 3. Fall back to the free reader when Gemini is unavailable (no internet, quota used up, not set up).
if 'readBlobAI' not in s: sub("async function readBlob(blob){",
    "async function readBlob(blob){if(readMode!=='free'&&smp&&!(await aiOK()))return readBlobFree(blob);"
    "try{return await readBlobAI(blob)}catch(e){if(readMode==='free'||!smp)throw e;return readBlobFree(blob)}}\n"
    "async function readBlobFree(blob){const c=parseCard(await ocrText(blob,'Reading on this phone'));delete c.raw;delete c.notes;return c}\n"
    "async function aiOK(){if(!smp)return false;try{return !!(await (window.aiReady?window.aiReady():true))}catch(e){return false}}\n"
    "async function readBlobAI(blob){")
sub("  if(readMode==='free'||!smp){const fc=await freeCards(bms,bigs);",
    "  if(readMode!=='free'&&smp&&!(await aiOK()))toast('Gemini not available — reading on this phone instead');\n"
    "  if(readMode==='free'||!smp||!(await aiOK())){const fc=await freeCards(bms,bigs);")
sub("    if(readMode==='free'||!smp){try{for(let i=0;i<imgs.length;i++)",
    "    if(readMode==='free'||!smp||!(await aiOK())){try{for(let i=0;i<imgs.length;i++)")

# 4. Cache-busting so phones pick up new adapter/config right after an update.
import time
v = time.strftime('%Y%m%d%H%M')
s = re.sub(r'src="(firebase-(?:adapter|config)\.js)(\?v=\d+)?"', lambda m: 'src="%s?v=%s"' % (m.group(1), v), s)

open(path, 'w', encoding='utf-8').write(s)
print('patched', path)
