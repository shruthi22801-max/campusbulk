"""Matching, pricing and approval rules. Money is in whole paise, so totals are exact."""
import datetime as dt


def buffered(heads, pct):
    return (heads * (100 + pct) + 99) // 100          # rounded up


def quote(kitchen, heads, rules):
    # Slide rates include delivery and taxes. Allocate the inclusive amount in paise.
    unit = round(kitchen["bulk_price"] * 100)
    total = unit * heads
    delivery = min(rules["delivery_fee"] * 100, total * 100 // (100 + rules["delivery_gst_pct"]))
    delivery_gst = round(delivery * rules["delivery_gst_pct"] / 100)
    inclusive = total - delivery - delivery_gst
    food = round(inclusive * 100 / (100 + rules["food_gst_pct"]))
    return dict(heads=heads, bulk_price=unit, food=food, food_gst=inclusive-food,
                delivery=delivery, delivery_gst=delivery_gst, total=total, per_head=unit)


def event_time(event):
    return dt.datetime.fromisoformat(f"{event['date']}T{event['time']}")


def reasons_out(k, event, rules, now):
    """Plain-language reasons a kitchen cannot take the event. Empty means it qualifies."""
    out, heads = [], event["heads"]
    need = buffered(heads, rules["buffer_pct"])
    if k["capacity"] < need:
        out.append(f"Capacity is {k['capacity']} meals; {need} needed ({heads} people plus {rules['buffer_pct']}%)")
    if event["veg"] and not k["veg"]:
        out.append("No veg option")
    if heads > event["veg"] and not k["nonveg"]:
        out.append("No non-veg option")
    if not k["slot_start"] <= event["time"] <= k["slot_end"]:
        out.append(f"Slot is {k['slot_start']} to {k['slot_end']}; event is at {event['time']}")
    hours = (event_time(event) - now).total_seconds() / 3600
    if hours < k["notice_hours"]:
        out.append(f"Needs {k['notice_hours']} hours' notice; the event is {max(0, int(hours))} hours away")
    if k["distance_km"] > rules["range_km"]:
        out.append(f"{k['distance_km']} km away; the limit is {rules['range_km']} km")
    q = quote(k, heads, rules)
    if q["total"] > round(event["budget"] * 100) * heads:
        out.append(f"All-in price is ₹{q['per_head'] / 100:.2f} a head; the budget is ₹{event['budget']:g}")
    return out


def match(kitchens, event, rules, now):
    ok, no = [], []
    for k in kitchens:
        why = reasons_out(k, event, rules, now)
        (no if why else ok).append({**k, "quote": quote(k, event["heads"], rules), "reasons": why})
    ok.sort(key=lambda kitchen: (kitchen["quote"]["total"], kitchen["distance_km"]))
    return ok, no
