#!/usr/bin/env python3
"""Campus Bulk demo server. Standard library only. Run: python3 prototype/server.py [port]"""
import copy
import datetime as dt
import json
import os
import re
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import logic

# Render runs on UTC; event times and deadlines are Indian time.
if hasattr(time, "tzset"):
    os.environ["TZ"] = os.environ.get("TZ") or "Asia/Kolkata"
    time.tzset()

PUBLIC_HOST = os.environ.get("RENDER_EXTERNAL_HOSTNAME")  # set by Render

HERE = Path(__file__).resolve().parent
MCP = HERE.parent / "swiggy-mcp"
PORT = int(sys.argv[1] if __name__ == "__main__" and len(sys.argv) > 1 else os.environ.get("PORT", 8420))
SEED = json.loads((HERE / "data.json").read_text(encoding="utf-8"))
PAGES = {"/": ("index.html", "text/html"), "/approve": ("index.html", "text/html"),
         "/invite": ("index.html", "text/html"),
         "/app.js": ("app.js", "text/javascript"), "/style.css": ("style.css", "text/css")}
MENUS = ["menu-dabba-garam", "menu-box8", "menu-nothing-but-chicken"]
LOCK = threading.Lock()
S = {}


class Bad(Exception):
    """A message that is safe to show the user."""


def reset():
    event = copy.deepcopy(SEED["event"])
    today = dt.date.today()
    date = dt.date(today.year, 11, 12)
    event["date"] = date.replace(year=today.year + int(date <= today + dt.timedelta(days=1))).isoformat()
    S.clear()
    S.update(event=event, kitchens=copy.deepcopy(SEED["kitchens"]), planned=False, chosen=None,
             quote=None, approval={"status": "none"}, funded=False, locked=False, delivered=0, delayed=False, rating=None)


def clear_order():
    S.update(chosen=None, quote=None, approval={"status": "none"}, funded=False, locked=False, delivered=0, delayed=False, rating=None)


def number(value, low, high, name, whole=True):
    try:
        n = float(value)
    except (TypeError, ValueError):
        raise Bad(f"{name} must be a number")
    if not low <= n <= high or (whole and n != int(n)):
        raise Bad(f"{name} must be {'a whole number ' if whole else ''}from {low} to {high}")
    return int(n) if whole else round(n, 2)


def clock(value, name):
    if not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", str(value)):
        raise Bad(f"{name} must be a time")
    return str(value)


def deadline():
    return logic.event_time(S["event"]) - dt.timedelta(hours=SEED["rules"]["cutoff_hours"])


def view():
    ok, no = logic.match(S["kitchens"], S["event"], SEED["rules"], dt.datetime.now())
    timeline = copy.deepcopy(SEED["timeline"])
    offset = logic.event_time(S["event"]) - logic.event_time({**S["event"], "time": "16:30"})
    timeline[-1]["text"] = "Delivered at " + S["event"]["venue"]
    for item in timeline:
        if S["delayed"] and item is timeline[-1]:
            offset += dt.timedelta(minutes=15)
        item["time"] = (dt.datetime.strptime(item["time"], "%H:%M") + offset).strftime("%H:%M")
    return {**S, "late": dt.datetime.now() >= deadline(), "deadline": deadline().strftime("%d %b, %I:%M %p"), "rules": SEED["rules"], "matches": ok, "rejected": no, "timeline": timeline,
            "invoice": SEED["invoice"], "approver": SEED["approval"]["approver"]}


def plan(b):
    if S["locked"]:
        raise Bad("Start over to plan a new event.")
    heads = number(b.get("heads"), 30, 150, "Head count")
    veg = number(b.get("veg"), 0, heads, "Veg meals")
    budget = number(b.get("budget"), 1, 2000, "Budget", whole=False)
    at = clock(b.get("time"), "Event time")
    try:
        date = dt.date.fromisoformat(str(b.get("date"))).isoformat()
    except ValueError:
        raise Bad("Pick a valid date")
    venue = str(b.get("venue", "")).strip()[:80]
    if not venue:
        raise Bad("Enter a venue")
    title = str(b.get("title", S["event"]["title"])).strip()[:80]
    if not title or dt.datetime.fromisoformat(date+"T"+at) <= dt.datetime.now():
        raise Bad("Enter an event name and a future date and time.")
    S["event"].update(title=title, heads=heads, veg=veg, budget=budget, time=at, date=date, venue=venue)
    S["planned"] = True
    clear_order()


def choose(b):
    ok, _ = logic.match(S["kitchens"], S["event"], SEED["rules"], dt.datetime.now())
    k = next((k for k in ok if k["id"] == b.get("id")), None)
    if S["locked"] or not S["planned"] or not k:
        raise Bad("That kitchen does not qualify for this event")
    clear_order()
    # The chosen kitchen is copied, so later panel edits cannot change a quote already sent.
    S.update(chosen=k, quote=k["quote"], approval={"status": "pending"})


def approve(b):
    if S["approval"]["status"] != "pending":
        raise Bad("There is no quote waiting for approval")
    if b.get("decision") == "approve":
        if logic.event_time(S["event"]) <= dt.datetime.now():
            raise Bad("The event has passed.")
        late = dt.datetime.now() >= deadline()
        if late and not b.get("exception"):
            raise Bad("The 24-hour deadline passed. Reload to review the exception.")
        q = S["quote"]
        S["approval"] = {"status": "approved", "exception": late, "per_head": q["per_head"], "total": q["total"], "heads": q["heads"]}
    elif b.get("decision") == "reject":
        S["approval"] = {"status": "rejected", "reason": str(b.get("reason", "")).strip()[:200] or "No reason given"}
    else:
        raise Bad("Choose approve or reject")


def headcount(b):
    if S["approval"]["status"] != "approved" or S["locked"]:
        raise Bad("Head count can change only after approval and before the order is locked")

    heads = number(b.get("heads"), 30, 150, "Head count")
    event = {**S["event"], "heads": heads, "veg": number(b.get("veg"), 0, heads, "Veg meals")}
    why = logic.reasons_out(S["chosen"], event, SEED["rules"], dt.datetime.now())
    if why:
        raise Bad("This kitchen cannot take the change. " + ". ".join(why))
    q = logic.quote(S["chosen"], heads, SEED["rules"])
    if event == S["event"]:
        return
    S.update(event=event, quote=q, funded=False)
    S["approval"] = {"status": "pending", "again": "The meal request changed"}


def check_deadline():
    if dt.datetime.now() >= logic.event_time(S["event"]):
        raise Bad("The event has passed.")
    if dt.datetime.now() >= deadline() and not S["approval"].get("exception"):
        S.update(funded=False, approval={"status": "pending", "again": "The approval expired"})
        raise Bad("Approval expired. Reload for faculty review.")


def fund(b):
    """Simulate the accounts office confirming the exact current quote."""
    if S["approval"]["status"] != "approved" or S["locked"]:
        raise Bad("Faculty must approve the quote first.")
    check_deadline()
    if b.get("total") != S["quote"]["total"]:
        raise Bad("The quote changed. Reload and check the final amount.")
    S["funded"] = True


def lock(_):
    if not S["funded"]:
        raise Bad("Accounts must confirm society funds first.")
    if S["approval"]["status"] != "approved" or S["locked"]:
        raise Bad("The quote must be approved before it can be locked")
    check_deadline()
    S["locked"] = True


def advance(b):
    if not S["locked"] or S["delivered"] >= len(SEED["timeline"]):
        raise Bad("There is no further delivery update")
    if S["delivered"] == len(SEED["timeline"]) - 1 and b.get("otp") != "4821":
        raise Bad("Enter the four-digit demo code to confirm handover.")
    S["delivered"] += 1


def kitchen(b):
    k = next((k for k in S["kitchens"] if k["id"] == b.get("id")), None)
    if not k:
        raise Bad("Unknown kitchen")
    new = {"capacity": number(b.get("capacity"), 0, 500, "Capacity"),
           "notice_hours": number(b.get("notice_hours"), 0, 168, "Notice"),
           "bulk_price": number(b.get("bulk_price"), 1, 2000, "Bulk price", whole=False),
           "slot_start": clock(b.get("slot_start"), "Slot start"),
           "slot_end": clock(b.get("slot_end"), "Slot end"),
           "veg": b.get("veg") is True, "nonveg": b.get("nonveg") is True}
    if new["slot_start"] >= new["slot_end"]:
        raise Bad("The slot must end after it starts")
    k.update(new)


def template(b):
    if b.get("large"):
        if S["locked"]:
            raise Bad("Start over to change the event.")
        reset()
        S["event"].update(heads=120, veg=70)
        # The separate 120-person mockup needs a larger slot with the buffer.
        S["kitchens"][0]["capacity"] = 132
    else:
        if S["delivered"] != len(SEED["timeline"]):
            raise Bad("Finish the event first.")
        event = S["event"].copy()
        event["date"] = (dt.date.fromisoformat(event["date"]) + dt.timedelta(days=7)).isoformat()
        clear_order()
        S.update(event=event, planned=False)


def unavailable(_):
    if not S["chosen"] or S["locked"]:
        raise Bad("Choose an unlocked quote first.")
    for k in S["kitchens"]:
        if k["id"] == S["chosen"]["id"]:
            k["capacity"] = 0
    clear_order()


def delay(_):
    if not S["locked"] or S["delivered"] >= len(SEED["timeline"]):
        raise Bad("No delivery in progress.")
    S["delayed"] = True


def rate(b):
    if S["delivered"] != len(SEED["timeline"]):
        raise Bad("Delivery is pending.")
    S["rating"] = number(b.get("rating"), 1, 5, "Rating")


ACTIONS = {"template": template, "rate": rate, "unavailable": unavailable, "delay": delay, "fund": fund, "plan": plan, "choose": choose, "approve": approve, "headcount": headcount, "lock": lock,
           "advance": advance, "kitchen": kitchen, "reset": lambda _: reset()}


# ---- Swiggy MCP, read only ----
def tidy(data):
    """Keep only the fields we show. Nothing else reaches the browser."""
    keep = {"name": "name", "areaName": "area", "distanceKm": "km", "avgRating": "rating",
            "costForTwo": "cost", "availabilityStatus": "status"}
    return [{new: r.get(old) for old, new in keep.items()} for r in data["restaurants"][:6]]


def stamp(path):
    return dt.datetime.fromtimestamp(path.stat().st_mtime).strftime("%d %b %Y, %H:%M")


def saved():
    out = {"source": "saved", "restaurants": [], "when": None, "menus": []}
    try:
        path = MCP / "data" / "food-search-nmims-thali.json"
        out.update(restaurants=tidy(json.loads(path.read_text(encoding="utf-8"))), when=stamp(path))
    except (OSError, ValueError, KeyError, TypeError):
        pass
    for name in MENUS:
        try:
            path = MCP / "data" / f"{name}.json"
            menu = json.loads(path.read_text(encoding="utf-8"))
            items = {i["name"]: {"name": i["name"], "price": i["price"], "veg": bool(i.get("isVeg"))}
                     for c in menu["categories"] for i in c.get("items") or []
                     if re.search(r"meal|thali|roll|biryani|khichdi", i["name"], re.I)}
            out["menus"].append({"name": menu["restaurant"]["name"], "when": stamp(path),
                                 "items": sorted(items.values(), key=lambda i: i["price"])[:4]})
        except (OSError, ValueError, KeyError, TypeError):
            pass
    return out


LIVE = {"at": 0.0, "data": None}
LIVE_LOCK = threading.Lock()


def live():
    """One fixed, read-only search. Any failure returns the saved file instead."""
    with LIVE_LOCK:
        if LIVE["data"] and time.time() - LIVE["at"] < 600:
            return LIVE["data"]
        base = saved()
        if time.time() - LIVE["at"] < 30:
            return {**base, "fallback": True}
        LIVE["at"] = time.time()
        try:
            book = json.loads((MCP / "data" / "addresses.json").read_text(encoding="utf-8"))["addresses"]
            guide = (HERE.parent / "builder.md").read_text(encoding="utf-8")
            address = next(a["id"] for a in book if f"ADDR={a['id']}" in guide)   # the campus address
            run = subprocess.run([sys.executable, str(MCP / "swiggy.py"), "call", "food", "search_restaurants",
                                  json.dumps({"addressId": address, "query": "thali"})],
                                 capture_output=True, text=True, timeout=25, stdin=subprocess.DEVNULL)
            found = tidy(json.loads(run.stdout)) if run.returncode == 0 else []
            if not found:
                raise ValueError
            LIVE["data"] = {**base, "source": "live", "restaurants": found,
                            "when": dt.datetime.now().strftime("%d %b %Y, %H:%M")}
            return LIVE["data"]
        except Exception:
            print("Live search failed; using the saved file.", file=sys.stderr)
            return {**base, "fallback": True}


class Handler(BaseHTTPRequestHandler):
    def reply(self, code, body, kind="application/json"):
        data = body if isinstance(body, bytes) else json.dumps(body, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", f"{kind}; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Security-Policy", "default-src 'self'; img-src 'self' data:")
        self.end_headers()
        self.wfile.write(data)

    def local(self):
        """Refuse requests that another website makes to this port."""
        hosts = {f"127.0.0.1:{PORT}", f"localhost:{PORT}"}
        origin = self.headers.get("Origin")
        allowed = {f"http://{h}" for h in hosts}
        if PUBLIC_HOST:
            hosts.add(PUBLIC_HOST)
            allowed.add(f"https://{PUBLIC_HOST}")
        return self.headers.get("Host") in hosts and (not origin or origin in allowed)

    def do_GET(self):
        path = self.path.split("?")[0]
        if not self.local():
            return self.reply(403, {"error": "Local use only"})
        if path in PAGES:
            name, kind = PAGES[path]
            path = HERE / "static" / name
            if not path.is_file():
                path = HERE / name  # files uploaded without the static folder
            return self.reply(200, path.read_bytes(), kind)
        if path == "/api/state":
            with LOCK:
                return self.reply(200, view())
        if path == "/api/mcp":
            return self.reply(200, saved())
        self.reply(404, {"error": "Not found"})

    def do_POST(self):
        name = self.path.replace("/api/", "", 1)
        if not self.local() or "application/json" not in self.headers.get("Content-Type", ""):
            return self.reply(403, {"error": "Local use only"})
        try:
            size = int(self.headers.get("Content-Length") or 0)
            if not 0 <= size <= 10000:
                raise Bad("Request is too large")
            body = json.loads(self.rfile.read(size) or b"{}")
            if not isinstance(body, dict):
                raise Bad("Bad request")
            if name == "mcp-live":
                return self.reply(200, live())
            if name not in ACTIONS:
                return self.reply(404, {"error": "Not found"})
            with LOCK:
                ACTIONS[name](body)
                return self.reply(200, view())
        except Bad as err:
            self.reply(400, {"error": str(err)})
        except ValueError:
            self.reply(400, {"error": "Bad request"})

    def log_message(self, *_):
        pass


if __name__ == "__main__":
    reset()
    server = ThreadingHTTPServer(("0.0.0.0" if PUBLIC_HOST else "127.0.0.1", PORT), Handler)
    print(f"Campus Bulk demo: http://127.0.0.1:{PORT}  (Ctrl+C to stop)")
    if "--open" in sys.argv[2:]:
        import webbrowser
        webbrowser.open(f"http://127.0.0.1:{PORT}/")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
