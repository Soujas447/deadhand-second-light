import json, sys, collections, statistics as st
sys.stdout.reconfigure(encoding='utf-8')
S = (sys.argv[1] if len(sys.argv) > 1 else '.') + '/'
res = []
for b in range(4):
    for line in open(S + f'q{b}.out', encoding='utf-8'):
        if line.startswith('[{'): res += json.loads(line)
        elif 'rror' in line: print('batch', b, line[:200])
N = [(p['persona'], i, n) for p in res for i, n in enumerate(p['nights'])]
print('personas', len(res), 'nights', len(N), 'errors', sum(len(n['errors']) for _, _, n in N), collections.Counter(e for _, _, n in N for e in n['errors']).most_common(3))
jobs = [(p, i, j) for p, i, n in N for j in n['jobs']]
print('chases', len(jobs))
# AI read rate by night and by bank index across night 1
for k in range(3):
    js = [j for p, i, j in jobs if i == k]
    r = sum(j['said'] == j['exit'] for j in js)
    print(f'night {k+1}: top guess right {r}/{len(js)} = {100*r/len(js):.0f}%   mean top confidence {st.mean(j["top"] for j in js):.2f}   gave your exit {st.mean(j["pExit"] for j in js):.2f}')
for b in range(1, 6):
    js = [j for p, i, j in jobs if i == 0 and j['job'] == b]
    print(f'  night 1 bank {b}: right {100*sum(j["said"]==j["exit"] for j in js)/len(js):.0f}%  gave your exit {st.mean(j["pExit"] for j in js):.2f}')
print('\npolicy       chases  AI right  gave-exit  score/night')
pol = collections.defaultdict(list); sc = collections.defaultdict(list)
for p, i, j in jobs: pol[p['exitPolicy']].append(j)
for p, i, n in N: sc[p['exitPolicy']].append(n.get('score', 0))
for k in sorted(pol):
    js = pol[k]
    print(f'{k:11s} {len(js):6d}  {100*sum(j["said"]==j["exit"] for j in js)/len(js):6.0f}%  {st.mean(j["pExit"] for j in js):8.2f}  {st.mean(sc[k]):10.0f}')
print('\nfake rate  chases  committed  baited  bluffCalled  doubleBluff  score/night')
fk = collections.defaultdict(list); fs = collections.defaultdict(list)
for p, i, j in jobs: fk[p['fake']].append(j)
for p, i, n in N: fs[p['fake']].append(n.get('score', 0))
for k in sorted(fk):
    js = fk[k]; f = [j['fact'] or {} for j in js]
    print(f'{k:9} {len(js):7d} {100*sum("send" in j["ev"] for j in js)/len(js):9.0f}% {100*sum(x.get("baited",0) for x in f)/len(js):6.0f}% {100*sum(x.get("bluffCalled",0) for x in f)/len(js):10.0f}% {100*sum(x.get("doubleBluff",0) for x in f)/len(js):10.0f}% {st.mean(fs[k]):10.0f}')
print('\nreal fakes only (fake exit set):')
fj = [j for p, i, j in jobs if j['fake'] >= 0]
print(f'  {len(fj)} fakes: car sent {100*sum("send" in j["ev"] for j in fj)/len(fj):.0f}%  baited {100*sum((j["fact"] or {}).get("baited",0) for j in fj)/len(fj):.0f}%  bluff called {100*sum((j["fact"] or {}).get("bluffCalled",0) for j in fj)/len(fj):.0f}%')
hon = [j for p, i, j in jobs if j['fake'] < 0]
print(f'  {len(hon)} honest: bluff wrongly called {100*sum((j["fact"] or {}).get("bluffCalled",0) for j in hon)/len(hon):.0f}%  "double bluff" credit {100*sum((j["fact"] or {}).get("doubleBluff",0) for j in hon)/len(hon):.0f}%')
t = sorted(j['t'] for p, i, j in jobs)
print('\nchase s: p10 %d median %d p90 %d; under 6 s %d of %d; no car ever sent %d%%' % (t[len(t)//10], t[len(t)//2], t[9*len(t)//10], sum(1 for x in t if x < 6), len(t), 100*sum(1 for p,i,j in jobs if 'send' not in j['ev'])//len(jobs)))
# orders
done = collections.Counter(); off = collections.Counter()
for p, i, n in N:
    for o in n['orders']: off[o] += 1
    line = n.get('ordersLine', '')
    # ✓ lines
    for part in line.split('\n'):
        if part.startswith('✓'): done[part[2:].strip()] += 1
print('\norders offered', sum(off.values()), 'done', sum(done.values()), '=', f'{100*sum(done.values())/max(1,sum(off.values())):.0f}%')
for k, c in done.most_common(): print('  done', c, k)
print('offered', dict(off))
# night counts
ords = [n.get('ordersLine', '').count('✓') for _, _, n in N]
print('orders done per night', dict(sorted(collections.Counter(ords).items())))
# rivalry / next
heads = collections.Counter(n.get('rival', '').split(' ·')[0][:30] for _, i, n in N if i == 2)
print('\nnight-3 rivalry headline', dict(heads))
nx = collections.Counter(n.get('next', '').split(' ·')[0] for _, i, n in N)
print('next-night bets', nx.most_common(8))
scs = [n.get('score', 0) for _, _, n in N]
q = sorted(scs)
print('\nscore: p10 %d median %d p90 %d' % (q[len(q)//10], q[len(q)//2], q[9*len(q)//10]))
cr = collections.defaultdict(list)
for p, i, n in N: cr[p['crew']].append(n.get('score', 0))
print('crew pick -> score', {k: round(st.mean(v)) for k, v in cr.items()})
cl = collections.defaultdict(list)
for p, i, n in N: cl[p['call']].append(n.get('score', 0))
print('call-shot rate -> score', {k: round(st.mean(v)) for k, v in sorted(cl.items())})
