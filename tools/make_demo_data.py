#!/usr/bin/env python3
"""Generate the VALOR programmes demo table used by VALOR42's Demo button.

SYNTHETIC DATA. The programme structure is real (DTSA, exchanges, demo days, Centers of
Excellence, joint R&D hosted with SRI International; Brave1 and UCDI as referral sources),
but every startup, team, score, amount and outcome is invented, and volumes are inflated
far beyond the real cohorts so that every chart has something to show.

One row = one startup's application to one programme edition, January 2023 to November 2026.
Extract date: 30 November 2026. Nothing in the file happens after it: editions still running
on that date have Status "In progress", no TRL at Exit, and only the outcomes accrued so far.
Funds Raised ($), Pilots and Contract Value ($) count what a participant achieved within twelve
months after its edition, cut at the extract date. Outcome columns are empty for rejected
applications. Participants is 1 for a selected application, 0 otherwise (so SUM gives a
count and SUM / COUNT a selection rate). TRL Gain is TRL at Exit minus TRL at Entry, for
completed participations only.

Stories built into the data (numbers MEASURED on the generated file, see the README):
  * DTSA is selective: 210 of 1,260 applicants selected (16.7 %, about 1 in 6; 16.6 % for the
    2025 cohort, 16.7 % for 2026). Demo days take 50.0 %, exchanges 40.0 %, Centers of Excellence
    sprints 35.1 %, joint R&D 25.0 %.
  * Referral changes the odds: Brave1 referrals are selected 58.4 % of the time and alumni
    referrals 55.4 %, against 25.0 % for the open call (UCDI 46.6 %, investor network 37.4 %,
    embassies 25.9 %). Inside DTSA: alumni 39.0 %, Brave1 35.4 %, open call 8.9 %.
  * Domains shift (share of applications by year, 2023 -> 2026): EW & spectrum 7.4 % -> 12.4 %,
    AI & autonomy 11.2 % -> 16.2 %; aerial drones stay the largest domain every year but fall
    from 36.1 % to 24.9 %; maritime & underwater goes 3.7 %, 4.4 %, 6.7 %, 9.3 %, once the
    Asia-Pacific track starts (27.4 % of Asia-Pacific applicants are maritime, 4.7 % of others).
  * Asia-Pacific track: 18 Asia-Pacific applications in 2023-2024 together (under 1 %), then
    142 in 2025 (7.6 %, Exchange Tokyo 2025) and 264 in 2026 (17.0 %, Exchange Taipei 2026 and
    Exchange Manila 2026). 56.6 % of the 525 applicants to the three track editions are
    Asia-Pacific startups.
  * Battle-tested startups do better after the programme. Among 1,848 completed participations,
    battle-tested ones raised money 62.2 % of the time (others 49.3 %), with a median of $470,000
    (others $0) and a median of $2.11 M among those that raised (others $0.97 M); 29.0 % won a
    contract (others 6.6 %), and they hold 90.7 % of the contract value.
  * TRL gain of completed participations: DTSA +1.52 on average, joint R&D +1.26, Centers of
    Excellence sprints +0.65, exchanges +0.11, demo days +0.03.
  * Investor meetings track funds raised: correlation 0.50 per startup (sum over its
    participations), 0.39 per participation. Contract value is concentrated: 325 of 1,774
    participating startups won a contract; the top 10 % of them (33 startups) hold 60.8 % of the
    $239 M, the top 5 startups 30.6 %.
  * Pre-seed teams of three or fewer withdraw more: 30 of 306 such participations (9.8 %)
    against 56 of 1,782 for everyone else (3.1 %).
  Also: satisfaction (completed, 1-5) averages 4.52 for DTSA and 3.73 for demo days; funds
  raised scale with stage; non-dual-use startups win larger contracts, dual-use ones raise more.
Totals: 5,836 applications (843 in 2023, 1,584 in 2024, 1,857 in 2025, 1,552 in January to
November 2026) from 4,127 invented startups to 37 editions of 5 programmes; 2,088 participations
(1,848 completed, 154 in progress, 86 withdrawn), 3,748 rejected.

Writes src/samples/valor-programmes.csv and src/samples/demo-data.js.
Deterministic (fixed seed), standard library only, so it also runs on GitHub Actions.
"""
import csv
import io
import json
import math
import random
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "src" / "samples"
NAME = "valor-programmes.csv"
EXTRACT = date(2026, 11, 30)
R = random.Random(20261130)

# ----------------------------------------------------------------- structure

DTSA, EXCH, DEMO, COE, RND = ("DTSA Accelerator", "Defense Innovation Exchange", "Open Innovation Demo Day",
                              "Centers of Excellence Sprint", "Joint R&D Project")
DOMAINS = ["Aerial drones", "Maritime & underwater", "Ground robotics", "EW & spectrum", "AI & autonomy",
           "Sensing, ISR & space", "Cyber", "Energy & logistics"]   # eight, so every domain gets its own colour
# Share of new applicants by domain, January 2023 and November 2026 (linear in between).
DOM_2023 = [0.35, 0.04, 0.10, 0.06, 0.09, 0.18, 0.10, 0.08]
DOM_2026 = [0.25, 0.06, 0.09, 0.14, 0.18, 0.15, 0.06, 0.07]
STAGES = ["Pre-seed", "Seed", "Series A", "Series B+"]
REGIONS = ["Ukraine", "United States", "Europe & NATO", "Asia-Pacific", "Other"]
COUNTRIES = {
    "Ukraine": [("Ukraine", 1)],
    "United States": [("United States", 1)],
    "Europe & NATO": [("Poland", 18), ("Estonia", 10), ("Lithuania", 9), ("Germany", 12), ("United Kingdom", 12),
                      ("France", 8), ("Finland", 7), ("Latvia", 5), ("Netherlands", 5), ("Sweden", 4),
                      ("Czechia", 4), ("Romania", 3), ("Denmark", 3), ("Canada", 5)],
    "Asia-Pacific": [("Japan", 30), ("Taiwan", 25), ("Philippines", 15), ("South Korea", 14), ("Australia", 10),
                     ("Singapore", 6)],
    "Other": [("Israel", 30), ("Moldova", 20), ("Georgia", 20), ("India", 15), ("United Arab Emirates", 15)],
}
REFERRALS = ["Open call", "Brave1", "UCDI", "Alumni referral", "Investor network", "Embassy & consulates"]
REF_UA = [0.36, 0.30, 0.15, 0.07, 0.07, 0.05]
REF_OTHER = [0.56, 0.01, 0.02, 0.09, 0.19, 0.13]
REF_BONUS = {"Open call": 0, "Brave1": 9, "UCDI": 5, "Alumni referral": 11, "Investor network": 4,
             "Embassy & consulates": 1}


def d(s):
    return date.fromisoformat(s)


def edition(name, prog, loc, a0, a1, s0, s1, n, pillar=None, focus=None, apac=False):
    pill = pillar or {DTSA: "Acceleration", EXCH: "Community", DEMO: "Community", COE: "Centers of Excellence",
                      RND: "R&D"}[prog]
    return dict(name=name, prog=prog, loc=loc, a0=d(a0), a1=d(a1), s0=d(s0), s1=d(s1), n=n, pillar=pill,
                focus=focus, apac=apac)


EDITIONS = [
    edition("DTSA 2025 Cohort", DTSA, "Menlo Park", "2024-10-01", "2025-01-15", "2025-03-03", "2025-09-26", 560),
    edition("DTSA 2026 Cohort", DTSA, "Menlo Park", "2025-10-01", "2026-01-15", "2026-03-02", "2026-09-25", 700),
    edition("Exchange Menlo Park 2023", EXCH, "Menlo Park", "2023-03-01", "2023-04-28", "2023-06-12", "2023-06-23", 150),
    edition("Exchange Kyiv 2023", EXCH, "Kyiv", "2023-07-03", "2023-08-31", "2023-10-09", "2023-10-20", 150),
    edition("Exchange Warsaw 2024", EXCH, "Warsaw", "2024-01-08", "2024-02-29", "2024-04-15", "2024-04-26", 155),
    edition("Exchange Menlo Park 2024", EXCH, "Menlo Park", "2024-06-03", "2024-07-31", "2024-09-09", "2024-09-20", 160),
    edition("Exchange Tokyo 2025", EXCH, "Tokyo", "2025-02-03", "2025-03-31", "2025-05-19", "2025-05-30", 170,
            pillar="Asia-Pacific Track", apac=True),
    edition("Exchange Warsaw 2025", EXCH, "Warsaw", "2025-06-02", "2025-07-31", "2025-09-15", "2025-09-26", 160),
    edition("Exchange Taipei 2026", EXCH, "Taipei", "2026-01-12", "2026-02-27", "2026-04-13", "2026-04-24", 180,
            pillar="Asia-Pacific Track", apac=True),
    edition("Exchange Kyiv 2026", EXCH, "Kyiv", "2026-03-02", "2026-04-24", "2026-06-08", "2026-06-19", 165),
    edition("Exchange Manila 2026", EXCH, "Manila", "2026-08-03", "2026-09-30", "2026-11-16", "2026-12-11", 175,
            pillar="Asia-Pacific Track", apac=True),
    edition("CoE Sprint EW 2024", COE, "Kyiv", "2023-12-01", "2024-01-31", "2024-03-04", "2024-05-10", 120,
            focus="EW & spectrum"),
    edition("CoE Sprint Aerial Drones 2024", COE, "Kyiv", "2024-06-03", "2024-07-31", "2024-09-02", "2024-11-08", 130,
            focus="Aerial drones"),
    edition("CoE Sprint Ground Robotics 2025", COE, "Kyiv", "2024-12-02", "2025-01-31", "2025-03-03", "2025-05-09", 125,
            focus="Ground robotics"),
    edition("CoE Sprint Autonomy 2025", COE, "Menlo Park", "2025-06-02", "2025-07-31", "2025-09-08", "2025-11-14", 135,
            focus="AI & autonomy"),
    edition("CoE Sprint EW 2026", COE, "Kyiv", "2025-12-01", "2026-01-30", "2026-03-02", "2026-05-08", 140,
            focus="EW & spectrum"),
    edition("CoE Sprint Autonomy 2026", COE, "Menlo Park", "2026-07-01", "2026-08-31", "2026-10-05", "2026-12-11", 145,
            focus="AI & autonomy"),
]
for y in (2023, 2024, 2025, 2026):
    EDITIONS.append(edition(f"Joint R&D {y}", RND, "Menlo Park", f"{y}-02-01", f"{y}-03-31", f"{y}-06-01",
                            f"{y + 1}-02-26", 130 + 10 * (y - 2023)))
DEMO_DAYS = [("2023-03-15", "Kyiv"), ("2023-06-14", "Menlo Park"), ("2023-09-20", "Warsaw"), ("2023-12-06", "Kyiv"),
             ("2024-03-13", "Kyiv"), ("2024-06-12", "Menlo Park"), ("2024-09-18", "Warsaw"), ("2024-12-04", "Kyiv"),
             ("2025-03-12", "Kyiv"), ("2025-06-11", "Menlo Park"), ("2025-09-17", "Warsaw"), ("2025-12-03", "Kyiv"),
             ("2026-03-11", "Kyiv"), ("2026-06-10", "Menlo Park"), ("2026-09-16", "Warsaw"), ("2026-11-18", "Kyiv")]
MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
for day, loc in DEMO_DAYS:
    dd = d(day)
    n = 95 + 9 * (dd.year - 2023)
    EDITIONS.append(edition(f"Demo Day {loc} {MONTHS[dd.month - 1]} {dd.year}", DEMO, loc,
                            str(dd - timedelta(days=52)), str(dd - timedelta(days=16)), day, day, n))

SEL_RATE = {DTSA: 1 / 6, EXCH: 0.40, DEMO: 0.50, COE: 0.35, RND: 0.25}
WITHDRAW = {DTSA: 0.07, EXCH: 0.03, DEMO: 0.02, COE: 0.06, RND: 0.06}
MENTOR = {DTSA: 64, EXCH: 10, DEMO: 2, COE: 22, RND: 30}
MEETINGS = {DTSA: 14, EXCH: 9, DEMO: 6, COE: 3, RND: 2}
PILOT_MULT = {DTSA: 1.5, EXCH: 0.8, DEMO: 0.5, COE: 1.4, RND: 1.3}
PARTNER = {DTSA: 1.6, EXCH: 0.9, DEMO: 0.3, COE: 1.2, RND: 1.0}
SATISF = {DTSA: 4.55, EXCH: 4.1, DEMO: 3.75, COE: 4.3, RND: 4.2}
TRL_GAIN = {DTSA: [(1, .5), (2, .5)], RND: [(0, .1), (1, .6), (2, .3)], COE: [(0, .4), (1, .55), (2, .05)],
            EXCH: [(0, .88), (1, .12)], DEMO: [(0, .97), (1, .03)]}
FUNDS_BASE = {"Pre-seed": 0.12e6, "Seed": 0.45e6, "Series A": 1.6e6, "Series B+": 4.5e6}

# ----------------------------------------------------------------- startups

SYL_A = ["Vel", "Kor", "Ost", "Bra", "Tal", "Ner", "Ard", "Lum", "Sar", "Dov", "Kel", "Mir", "Zor", "Pel", "Ryn", "Tov",
         "Cal", "Var", "Hel", "Bor", "Nov", "Strel", "Yar", "Kas", "Fen", "Gal", "Iv", "Lan", "Mor", "Rad", "Sev", "Tur",
         "Ul", "Vos", "Zel", "Dar", "Ek", "Hal", "Ner", "Ost", "Pry", "Sol", "Tav", "Vit"]
SYL_B = ["a", "e", "i", "o", "u", "ia", "ea", "o", "ar", "en", "ir", "on"]
SYL_C = ["trax", "nis", "dor", "vik", "lon", "mira", "teq", "sk", "vane", "lith", "rion", "dyne", "morph", "volt",
         "nova", "grid", "wave", "ka", "ros", "tis", "ven", "lan", "dar", "x", "ra", "len", "tek", "via"]
SUFFIX = ["", "", "", " Labs", " Systems", " Robotics", " Aero", " Marine", " Sense", " Works", " Tech", " Defence",
          " Autonomy", " Photonics", " Orbital", " Signal", " Mobility", " Power", " Analytics", " Dynamics"]
BANNED = {"anduril", "helsing", "skydio", "shield", "saronic", "palantir", "tekever", "quantum", "baykar", "hivemind",
          "epirus", "auterion", "swarmer", "delian", "vermeer", "origin", "rebellion", "stark", "arx", "tytan",
          "brinc", "fortem", "dedrone", "teledyne", "valor", "dtsa", "sri", "brave", "nova systems", "lumen", "vela"}


def pick(pairs_or_list, weights=None):
    if weights is None:
        items, w = zip(*pairs_or_list)
        return R.choices(items, w)[0]
    return R.choices(pairs_or_list, weights)[0]


_names = set()


def startup_name():
    while True:
        stem = R.choice(SYL_A) + R.choice(SYL_B) + R.choice(SYL_C)
        stem = stem[0].upper() + stem[1:].lower()
        name = stem + R.choice(SUFFIX)
        low = name.lower()
        if name not in _names and not any(b in low for b in BANNED):
            _names.add(name)
            return name


def year_frac(day):
    return min(1.0, max(0.0, (day - date(2023, 1, 1)).days / (date(2026, 11, 30) - date(2023, 1, 1)).days))


def new_startup(region, day, ed):
    t = year_frac(day)
    w = [a + (b - a) * t for a, b in zip(DOM_2023, DOM_2026)]
    if region == "Asia-Pacific":
        w[1] *= 7.0          # maritime-heavy island economies
    if ed["focus"]:
        w[DOMAINS.index(ed["focus"])] *= 2.0
    domain = pick(DOMAINS, w)
    stage_w = {DTSA: [.18, .44, .28, .10], RND: [.10, .30, .35, .25]}.get(ed["prog"], [.33, .38, .20, .09])
    stage = pick(STAGES, stage_w)
    bt_p = {"Ukraine": .55, "United States": .08, "Europe & NATO": .14, "Asia-Pacific": .03, "Other": .10}[region]
    if domain in ("Aerial drones", "EW & spectrum", "Ground robotics"):
        bt_p *= 1.3
    du_p = .75 if domain in ("Cyber", "Energy & logistics", "AI & autonomy", "Sensing, ISR & space") else .40
    age = {"Pre-seed": R.randint(0, 2), "Seed": R.randint(1, 4), "Series A": R.randint(2, 6),
           "Series B+": R.randint(4, 12)}[stage]
    return dict(name=startup_name(), region=region, country=pick(COUNTRIES[region]), founded=day.year - age,
                stage=stage, domain=domain, dual="Yes" if R.random() < du_p else "No",
                bt="Yes" if R.random() < min(bt_p, .85) else "No", team=team_size(stage), last=day, eds=set())


def team_size(stage):
    lo, hi = {"Pre-seed": (1, 7), "Seed": (3, 16), "Series A": (10, 45), "Series B+": (30, 180)}[stage]
    return int(round(math.exp(R.uniform(math.log(lo), math.log(hi)))))


def region_weights(ed, day):
    yr = day.year + (day.month - 1) / 12
    apac = 0.01 if yr < 2025 else 0.035 if yr < 2026 else 0.06
    if ed["apac"]:
        return [.20, .12, .10, .55, .03]
    base = {"Kyiv": [.60, .12, .20, apac, .05], "Menlo Park": [.40, .28, .22, apac, .05],
            "Warsaw": [.36, .12, .42, apac, .05]}[ed["loc"]]
    return base


def lognorm(mu_median, sigma):
    return mu_median * math.exp(R.gauss(0, sigma))


def poisson(lam):
    if lam <= 0:
        return 0
    L, k, p = math.exp(-lam), 0, 1.0
    while True:
        p *= R.random()
        if p <= L:
            return k
        k += 1


# ----------------------------------------------------------------- generate

def generate():
    pool = {r: [] for r in REGIONS}
    apps = []
    for ed in sorted(EDITIONS, key=lambda e: e["a0"]):
        span = (ed["a1"] - ed["a0"]).days
        cands = []
        for _ in range(ed["n"]):
            # Applications pile up towards the deadline.
            day = ed["a0"] + timedelta(days=int(span * R.random() ** 0.6))
            region = pick(REGIONS, region_weights(ed, day))
            olds = [s for s in pool[region] if ed["name"] not in s["eds"] and s["last"] < day]
            if olds and R.random() < 0.30:
                s = R.choice(olds)
                years = (day - s["last"]).days / 365
                if years > 0.7 and R.random() < 0.45 and s["stage"] != "Series B+":
                    s["stage"] = STAGES[STAGES.index(s["stage"]) + 1]
                    s["team"] = max(s["team"], team_size(s["stage"]))
            else:
                s = new_startup(region, day, ed)
                pool[region].append(s)
            s["eds"].add(ed["name"])
            s["last"] = day
            ref_w = REF_UA if region == "Ukraine" else REF_OTHER
            ref = pick(REFERRALS, ref_w)
            trl = max(2, min(8, {"Pre-seed": 3, "Seed": 4, "Series A": 5, "Series B+": 6}[s["stage"]]
                             + pick([-1, 0, 1], [.25, .5, .25]) + (1 if s["bt"] == "Yes" and R.random() < .4 else 0)))
            score = R.gauss(54, 11) + REF_BONUS[ref] + (6 if s["bt"] == "Yes" else 0) + (trl - 5) * 2.2
            if ed["focus"] == s["domain"]:
                score += 5
            cands.append(dict(day=day, s=s, ref=ref, trl=trl, score=max(0, min(100, round(score))),
                              stage=s["stage"], team=s["team"]))
        ranked = sorted(cands, key=lambda c: -c["score"] - R.random() * 0.01)
        k = round(len(ranked) * SEL_RATE[ed["prog"]])
        for i, c in enumerate(ranked):
            c["sel"] = i < k
            apps.append((ed, c))
    apps.sort(key=lambda x: (x[1]["day"], x[0]["name"]))
    rows = []
    seq = {}
    for ed, c in apps:
        rows.append(outcome(ed, c, seq))
    return rows


def outcome(ed, c, seq):
    s, prog = c["s"], ed["prog"]
    y = c["day"].year
    seq[y] = seq.get(y, 0) + 1
    row = {
        "Application Date": c["day"].isoformat(),
        "Application ID": f"VA-{y}-{seq[y]:04d}",
        "Startup": s["name"],
        "HQ Country": s["country"],
        "Region": s["region"],
        "Founded Year": s["founded"],
        "Stage": c["stage"],
        "Domain": s["domain"],
        "Dual-use": s["dual"],
        "Battle-tested": s["bt"],
        "Programme": prog,
        "Pillar": ed["pillar"],
        "Edition": ed["name"],
        "Location": ed["loc"],
        "Referral Source": c["ref"],
        "Team Size": c["team"],
        "TRL at Entry": c["trl"],
        "TRL at Exit": "",
        "TRL Gain": "",
        "Selection Score": c["score"],
        "Selected": "Yes" if c["sel"] else "No",
        "Participants": 1 if c["sel"] else 0,
        "Status": "Rejected",
        "Mentoring Hours": "", "Investor Meetings": "", "Funds Raised ($)": "", "Pilots": "",
        "Contract Value ($)": "", "Partnerships": "", "Satisfaction Score (1-5)": "",
    }
    if not c["sel"]:
        return row
    bt = s["bt"] == "Yes"
    small = c["stage"] == "Pre-seed" and c["team"] <= 3
    running = ed["s1"] > EXTRACT
    length = max(1, (ed["s1"] - ed["s0"]).days)
    if R.random() < WITHDRAW[prog] * (3.4 if small else 1.0):
        status, frac = "Withdrawn", R.uniform(0.1, 0.6)
        if running:
            frac = min(frac, max(0.05, (EXTRACT - ed["s0"]).days / length))
        window = 0.3 * frac
    elif running:
        status = "In progress"
        frac = max(0.05, (EXTRACT - ed["s0"]).days / length)
        window = 0.12 * frac
    else:
        status, frac = "Completed", 1.0
        window = min(1.0, (EXTRACT - ed["s1"]).days / 365)
    row["Status"] = status
    row["Mentoring Hours"] = max(0, round(R.gauss(MENTOR[prog], MENTOR[prog] * 0.18) * frac))
    stage_m = {"Pre-seed": .8, "Seed": 1.0, "Series A": 1.15, "Series B+": 1.3}[c["stage"]]
    meet = poisson(MEETINGS[prog] * stage_m * (1.2 if bt else 1.0) * frac)
    row["Investor Meetings"] = meet
    # Funds raised follow investor meetings (diminishing returns), stage and battle record.
    p_raise = min(0.92, (0.18 + 0.05 * meet + (0.12 if bt else 0)) * window ** 0.5)
    funds = 0
    if R.random() < p_raise:
        funds = (FUNDS_BASE[c["stage"]] * (0.35 + meet / 8) ** 0.9 * (1.9 if bt else 1.0)
                 * (1.25 if s["dual"] == "Yes" else 1.0) * lognorm(1, 0.55) * (0.4 + 0.6 * window))
        funds = int(round(funds, -4))
    row["Funds Raised ($)"] = funds
    pilots = poisson((0.35 + (0.9 if bt else 0) + 0.12 * max(0, c["trl"] - 4)) * PILOT_MULT[prog] * window)
    row["Pilots"] = pilots
    p_contract = min(0.9, (0.07 + (0.22 if bt else 0) + 0.05 * pilots) * window ** 0.5)
    contract = 0
    if R.random() < p_contract:
        contract = lognorm(180e3, 1.45) * (1.4 if s["dual"] == "No" else 1.0) * stage_m
        contract = int(round(contract, -3))
    row["Contract Value ($)"] = contract
    row["Partnerships"] = poisson(PARTNER[prog] * frac)
    if status == "Completed":
        gain = pick(TRL_GAIN[prog])
        exit_ = min(9, c["trl"] + gain)
        row["TRL at Exit"] = exit_
        row["TRL Gain"] = exit_ - c["trl"]
        sat = SATISF[prog] + 0.004 * (row["Mentoring Hours"] - MENTOR[prog]) + R.gauss(0, 0.6)
        row["Satisfaction Score (1-5)"] = max(1, min(5, round(sat)))
    return row


def write_demo():
    rows = generate()
    assert all(r["Application Date"] <= EXTRACT.isoformat() for r in rows)
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=list(rows[0].keys()), lineterminator="\n")
    w.writeheader()
    w.writerows(rows)
    text = buf.getvalue()
    OUT.mkdir(parents=True, exist_ok=True)
    for old in OUT.glob("*.csv"):
        if old.name != NAME:
            old.unlink()
    (OUT / NAME).write_text(text, encoding="utf-8")
    (OUT / "demo-data.js").write_text(
        "/* Generated by tools/make_demo_data.py - SYNTHETIC data for the Demo button: real VALOR programme\n"
        " * structure, invented startups and values, inflated volume. */\n"
        "window.VALOR42_DEMO_CSV = " + json.dumps(text) + ";\n",
        encoding="utf-8",
    )
    n_st = len({r["Startup"] for r in rows})
    print(f"{len(rows)} applications, {n_st} startups -> {OUT / NAME} ({len(text) / 1e6:.2f} MB)")


if __name__ == "__main__":
    write_demo()
