# Campus Bulk · TechFest

Run `python3 server.py` from the project folder. Open [Campus Bulk](http://127.0.0.1:8420) or the [society invite](http://127.0.0.1:8420/invite). The server holds one shared event in memory. **Start over** restores the 65-person preset.

## Rehearsal

1. Check TechFest, Main Lawn, 12 November, 4:30 PM, 65 people, 40 vegetarian meals and ₹180 per person. Click **Find kitchens**.
2. Compare Dabba Garam and Box8. Nothing But Chicken is over budget and lacks capacity. Under Dabba Garam click **View quote**. Check ₹165 per person and ₹10,725 total.
3. Click **Request approval**, **Open as the approver**, **Approve**, then **Back to the organiser**.
4. Keep the headcount unchanged. Click **Confirm funds as accounts**, then **Lock order for 65**.
5. Click **Show next update** four times, enter demo OTP **4821** and click **Confirm delivery**. Click **View invoice**. The preview can be printed. Rate the event and reuse its details for the following week.

The 120-person example under **Other event sizes** assumes a larger 132-meal slot to allow a 10% buffer. It totals ₹19,800. The standard example uses the PDF’s capacity of 120. The date rolls to the next 12 November with at least a day of lead time.

## Demo boundaries

All event offers, capacity, tax allocations, funding, faculty actions, tracking and billing are illustrative. The app uses rule-based matching. Changed meal requests require reapproval. Inside 24 hours faculty must approve an exception. A locked order is final. The OTP is for simulation only.

The Swiggy MCP search panel is hidden in this deployment because its data and client are not included. The app cannot place orders, charge anyone or issue tax invoices. All visitors share one event, and it resets when the server restarts.

From this directory run `python3 -B -m unittest test_flow` to check the examples and exceptions.

## Deploy on Render

New → Web Service → connect this repository. Build command: `pip install -r requirements.txt`. Start command: `python server.py`.
