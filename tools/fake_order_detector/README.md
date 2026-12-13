# Fake-order detector (Python)

This is a small, explainable risk scorer. It reads a JSON array of orders and prints a risk score for each order.

Run:
```
python3 detector.py orders.json
```

Suggested production use:
1. Export recent orders to JSON from the admin API.
2. Run the detector on that file.
3. Review flagged orders before shipping or payout.

No external Python packages are required.