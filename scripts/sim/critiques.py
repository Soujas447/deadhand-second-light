"""SIMULATED persona critiques: each persona's critique is written from its OWN numbers
(what the real police mind, scoring and orders did to it over 3 nights), not invented.

  python scripts/sim/critiques.py <dir with q0..q3.out> > docs/PERSONAS_200.md
"""
import json, sys, collections, statistics as st
sys.stdout.reconfigure(encoding='utf-8')
D = (sys.argv[1] if len(sys.argv) > 1 else '.') + '/'
EX = ['BRIDGE', 'TUNNEL', 'DOCKS', 'HIGHWAY']
res = []
import glob
for fn in sorted(glob.glob(D + '*.out')):
    for line in open(fn, encoding='utf-8'):
        if line.startswith('[{'): res += json.loads(line)
res.sort(key=lambda p: p['persona']['id'])

HABIT = {'fav': lambda p: f"favours the {EX[p['fav']]}", 'nearest': lambda p: 'takes the nearest exit', 'farthest': lambda p: 'takes the farthest exit',
         'random': lambda p: 'picks exits at random', 'rotate': lambda p: 'goes round the exits in turn', 'avoidLast': lambda p: 'never repeats its last exit',
         'sameLast': lambda p: 'repeats its last exit', 'counter': lambda p: 'takes whichever exit the AI rates lowest'}
FAKE = {0: 'never fakes', 0.3: 'fakes now and then', 0.7: 'fakes most runs', 1: 'fakes every run'}
SPEED = {15: 'a careful driver', 19: 'an average driver', 24: 'a fast driver'}
CALL = {0: 'never bets', 0.5: 'bets half the time', 1: 'always bets'}

def stats(p):
    jobs = [j for n in p['nights'] for j in n['jobs']]
    nights = p['nights']
    calls = [j for j in jobs if j.get('called', -1) >= 0]
    missed = [j for j in calls if j['called'] != j['exit']]
    fakes = [j for j in jobs if j['fake'] >= 0]
    f = lambda j: j.get('fact') or {}
    return dict(
        n=len(jobs), read=sum(j['said'] == j['exit'] for j in jobs) / max(1, len(jobs)),
        read1=st.mean([j['said'] == j['exit'] for j in nights[0]['jobs']]) if nights and nights[0]['jobs'] else 0,
        read3=st.mean([j['said'] == j['exit'] for j in nights[-1]['jobs']]) if nights and nights[-1]['jobs'] else 0,
        blocked=sum(j['exit'] in j['blocked'] for j in jobs), calls=len(calls), missed=len(missed),
        missLoss=sum(j.get('paid', 0) for j in missed), fakes=len(fakes),
        baited=sum(bool(f(j).get('baited')) for j in fakes), called=sum(bool(f(j).get('bluffCalled')) for j in fakes),
        wrongCall=sum(bool(f(j).get('bluffCalled')) for j in jobs if j['fake'] < 0), honest=sum(j['fake'] < 0 for j in jobs),
        nocar=sum('send' not in j['ev'] for j in jobs), t=st.median([j['t'] for j in jobs]) if jobs else 0,
        scores=[n.get('score', 0) for n in nights], orders=[n.get('ordersLine', '').count('✓') for n in nights],
        errors=sum(len(n['errors']) for n in nights), hpLow=sum(j.get('hp', 100) < 45 for j in jobs),
        bit=sum('bit' in j['ev'] for j in jobs))

def critique(p, s):
    """The most striking thing that happened to this persona, in its own words, with a suggestion."""
    out = []
    pct = lambda x: f'{round(100 * x)}%'
    if s['errors']:
        out.append(('bug', 9, f"The game broke on me {s['errors']} time(s). Nothing else matters until that is fixed."))
    if s['read'] >= 0.6:
        out.append(('read-hard', s['read'] * 5, f"It called my exit {pct(s['read'])} of the time (night 1: {pct(s['read1'])}, night 3: {pct(s['read3'])}). It worked out my habit fast. What I needed was a clearer nudge on how to break it, before I'd already lost a night."))
    if p['exitPolicy'] == 'counter' and s['read'] <= 0.15:
        out.append(('counter-free', 4.5, f"I just took whatever exit it rated lowest, and it read me only {pct(s['read'])} of the time. Its sealed guess never caught up with that. Only the live chase made me work."))
    if s['calls'] >= 3 and s['missed'] / s['calls'] >= 0.25:
        out.append(('bet-miss', 3 + s['missed'] / s['calls'] * 3, f"I lost {s['missed']} of my {s['calls']} bets. Usually it called my bluff and I had to change exits, so a smart reaction cost me a quarter of the bag. The bet should warn me when the police make me switch."))
    if s['fakes'] >= 4 and s['baited'] / s['fakes'] < 0.2:
        out.append(('fake-weak', 4 - s['baited'] / s['fakes'] * 5, f"I faked {s['fakes']} times and it only fell for it {s['baited']} times ({s['called']} times it called my bluff). Faking is the game's main trick, and most of the time it didn't pay."))
    if s['fakes'] >= 4 and s['baited'] / s['fakes'] >= 0.5:
        out.append(('fake-strong', 2 + s['baited'] / s['fakes'] * 2, f"It fell for {s['baited']} of my {s['fakes']} fakes. Great moments, but after a while it felt like a reliable trick rather than a gamble."))
    if s['honest'] >= 5 and s['wrongCall'] >= 2:
        out.append(('wrong-bluff', 3 + s['wrongCall'], (f"I never faked, yet it accused me of bluffing {s['wrongCall']} times." if p['fake'] == 0 else f"On {s['wrongCall']} of the runs where I went straight, it still accused me of faking.") + " That felt like it was reading a reputation, not me."))
    if s['nocar'] / max(1, s['n']) >= 0.4:
        out.append(('empty', 3 + s['nocar'] / s['n'] * 3, f"In {s['nocar']} of {s['n']} chases it never sent a car after my exit. Those chases had no moment where it committed against me."))
    if len(s['scores']) >= 3 and s['scores'][2] < s['scores'][0] * 0.8:
        out.append(('decline', 3.5, f"My score went down night after night (${s['scores'][0]:,} → ${s['scores'][2]:,}). The game is telling me it's learning me, but not how to fight back."))
    if s['orders'] and max(s['orders']) == 0:
        out.append(('orders', 3, "I didn't finish a single order in 3 nights. They read like someone else's game. One order per night should fit how I actually play."))
    if s['blocked'] >= 4:
        out.append(('roadblock', 2.5 + s['blocked'] * 0.3, f"I drove into a roadblock {s['blocked']} times out of {s['n']}. I didn't see them early enough to pick another exit."))
    if s['t'] <= 10:
        out.append(('short', 2, f"My chases lasted a median of {s['t']} s. Over before the AI had much to do."))
    if not out:
        top = f"It read me {pct(s['read'])} of the time, and I finished {sum(s['orders'])} orders over 3 nights."
        out.append(('fine', 1, f"{top} A fair fight. I'd play again, but nothing surprised me by night 3."))
    out.sort(key=lambda x: -x[1])
    return out[0], out[1:3]

rows, tally, detail = [], collections.Counter(), collections.defaultdict(list)
for p in res:
    P = p['persona']; s = stats(p)
    who = f"{SPEED[P['speed']].capitalize()} who {HABIT[P['exitPolicy']](P)}, {FAKE[P['fake']]} and {CALL[P['call']]}"
    main, extra = critique(P, s)
    tally[main[0]] += 1
    for e in extra: detail[e[0]].append(P['id'])
    rows.append((P['id'], who, main, s))

print('# 200 SIMULATED personas and their critiques (1 Jan 2027)\n')
print('**Nothing here comes from a real person.** Each persona is a script with its own habits. It plays 3 nights (15 chases) from an empty police file, through the game\'s real police mind, sealed predictions, roadblocks, scoring, bets, orders and crew (`scripts/sim/personas.js`). Its critique is then written from **its own numbers** (`scripts/sim/critiques.py`). Driving is a straight line, and crashes and busts are not modelled. See [SIMULATED_PASS.md](SIMULATED_PASS.md) for the method.\n')
print(f'**{len(res)} personas, {sum(len(p["nights"]) for p in res)} nights, {sum(len(n["jobs"]) for p in res for n in p["nights"])} chases, {sum(len(n["errors"]) for p in res for n in p["nights"])} errors.**\n')
print('## What they complained about most\n')
print('| Main complaint | Personas | Also raised by |')
print('|---|---|---|')
NAMES = {'bug': 'The game broke', 'read-hard': 'It read me too easily, with no way out', 'counter-free': 'Taking its lowest exit was free', 'bet-miss': 'My bet was lost because it made me switch', 'fake-weak': "Faking didn't pay", 'fake-strong': 'Faking was too reliable', 'wrong-bluff': 'It accused an honest driver of bluffing', 'empty': 'No car was ever sent', 'decline': 'My score fell each night', 'orders': 'Orders never fit me', 'roadblock': 'I kept hitting roadblocks', 'short': 'Chases too short', 'fine': 'A fair fight, nothing to fix'}
for k, c in tally.most_common():
    print(f'| {NAMES[k]} | {c} | {len(detail[k])} |')
print('\n## Every persona\n')
print('| # | Persona (SIMULATED) | AI read them | Nights ($) | Their critique |')
print('|---|---|---|---|---|')
for i, who, main, s in rows:
    print(f"| {i + 1} | {who} | {round(100 * s['read'])}% | {' / '.join(f'{x // 1000}k' for x in s['scores'])} | {main[2]} |")
