"""Milestone 1 summary: how often each (hashed) device transmits, and how strong it is.

Usage:  python analysis/m1_summary.py path/to/logs/
Reads every wifi_*.csv and ble_*.csv in the folder (copied from the SD card's /logs).
"""
import sys
from pathlib import Path

import pandas as pd


def summarise(df: pd.DataFrame, id_col: str, label: str) -> None:
    if df.empty:
        print(f"\n{label}: no rows")
        return
    rows = []
    for dev, g in df.groupby(id_col):
        t = g["t_ms"].sort_values()
        span_min = max((t.iloc[-1] - t.iloc[0]) / 60000.0, 1 / 60)
        rows.append({
            "device": dev,
            "rows": len(g),
            "per_min": round(len(g) / span_min, 1),
            "median_gap_s": round(t.diff().median() / 1000.0, 1) if len(t) > 1 else None,
            "rssi_min": g["rssi"].min(),
            "rssi_median": g["rssi"].median(),
            "rssi_max": g["rssi"].max(),
        })
    out = pd.DataFrame(rows).sort_values("rows", ascending=False)
    print(f"\n{label}: {len(df)} rows, {out.shape[0]} distinct hashed addresses")
    print(out.head(20).to_string(index=False))


def main() -> None:
    folder = Path(sys.argv[1] if len(sys.argv) > 1 else ".")
    wifi = pd.concat([pd.read_csv(p) for p in sorted(folder.glob("wifi_*.csv"))] or [pd.DataFrame()], ignore_index=True)
    ble = pd.concat([pd.read_csv(p) for p in sorted(folder.glob("ble_*.csv"))] or [pd.DataFrame()], ignore_index=True)
    for name, df in (("Wi-Fi", wifi), ("BLE", ble)):
        if not df.empty and df["t_src"].nunique() > 1:
            print(f"warning: {name} mixes GPS and boot timestamps; analyse sessions separately")
    summarise(wifi, "mac_hash", "Wi-Fi probe requests")
    if not wifi.empty:
        print(f"\nWi-Fi distinct fingerprints (ie_hash): {wifi['ie_hash'].nunique()} "
              f"vs distinct MAC hashes: {wifi['mac_hash'].nunique()}  (RQ3 first look)")
    summarise(ble, "addr_hash", "BLE advertisements")


if __name__ == "__main__":
    main()
