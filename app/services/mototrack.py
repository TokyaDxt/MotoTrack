from __future__ import annotations

import csv
import io
import math
import re
from datetime import datetime, timedelta
from typing import Any

DAY_LABELS_ID = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"]
MONTH_LABELS_ID = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"]


def parse_local_date(value: str) -> datetime | None:
    raw = value.strip()
    for fmt in ("%Y-%m-%dT%H:%M:%S", "%Y-%m-%d"):
        try:
            return datetime.strptime(raw, fmt)
        except ValueError:
            continue
    return None


def start_of_day(dt: datetime) -> datetime:
    return dt.replace(hour=0, minute=0, second=0, microsecond=0)


def parse_number_input(raw: str | int | float) -> float | None:
    if isinstance(raw, (int, float)):
        return float(raw) if math.isfinite(raw) else None
    if not isinstance(raw, str):
        return None

    cleaned = re.sub(r"rp|idr|km/j|km|liter|ltr|mnt|menit", "", raw.strip(), flags=re.IGNORECASE)
    cleaned = re.sub(r"\s+", "", cleaned)
    if not cleaned or not re.fullmatch(r"-?[\d.,]+", cleaned):
        return None

    has_comma = "," in cleaned
    has_dot = "." in cleaned

    if has_comma and has_dot:
        cleaned = cleaned.replace(".", "").replace(",", ".")
    elif has_comma:
        if cleaned.count(",") > 1:
            return None
        cleaned = cleaned.replace(",", ".")
    elif has_dot:
        parts = cleaned.split(".")
        if len(parts) > 2:
            if any(len(p) != 3 for p in parts[1:]):
                return None
            cleaned = "".join(parts)
        elif len(parts) == 2 and len(parts[1]) == 3 and len(parts[0]) >= 1:
            cleaned = "".join(parts)

    try:
        num = float(cleaned)
        return num if math.isfinite(num) else None
    except ValueError:
        return None


def haversine_distance_km(points: list[list[float]]) -> float:
    """Computes cumulative great-circle distance in km across [lat, lng] coordinates."""
    if len(points) < 2:
        return 0.0
    total = 0.0
    earth_radius_km = 6371.0
    for i in range(1, len(points)):
        lat1, lon1 = math.radians(points[i - 1][0]), math.radians(points[i - 1][1])
        lat2, lon2 = math.radians(points[i][0]), math.radians(points[i][1])
        dlat = lat2 - lat1
        dlon = lon2 - lon1
        a = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2
        c = 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))
        total += earth_radius_km * c
    return round(total, 2)


def validate_route_points(points: Any) -> list[list[float]]:
    if not isinstance(points, list):
        return []
    valid: list[list[float]] = []
    for pt in points:
        if (
            isinstance(pt, (list, tuple))
            and len(pt) == 2
            and isinstance(pt[0], (int, float))
            and isinstance(pt[1], (int, float))
            and -90.0 <= float(pt[0]) <= 90.0
            and -180.0 <= float(pt[1]) <= 180.0
        ):
            valid.append([round(float(pt[0]), 6), round(float(pt[1]), 6)])
    return valid


def filter_rides(
    rides: list[dict[str, Any]],
    *,
    vehicle_id: str | None = None,
    mode: str = "Semua",
    period: str | None = None,
    search: str = "",
    now: datetime | None = None,
) -> list[dict[str, Any]]:
    ref = now or datetime.now()
    today_start = start_of_day(ref)
    period_days = 30 if period == "30 hari" else (7 if period == "7 hari" else None)
    min_day = today_start - timedelta(days=period_days - 1) if period_days is not None else None
    query = search.strip().lower()

    result: list[dict[str, Any]] = []
    for ride in rides:
        # Show walking rides across all vehicles, motor rides filtered to active vehicle if specified
        if vehicle_id and ride["mode"] == "Motor" and ride.get("vehicle_id") != vehicle_id:
            continue
        if mode != "Semua" and ride["mode"] != mode:
            continue
        dt = parse_local_date(ride["date_iso"])
        if dt is None:
            continue
        if min_day is not None:
            ride_day = start_of_day(dt)
            if ride_day < min_day or ride_day > today_start:
                continue
        if query:
            haystack = f"{ride['name']} {ride['mode']} {ride.get('notes') or ''}".lower()
            if query not in haystack:
                continue
        result.append(ride)

    result.sort(key=lambda r: r["date_iso"], reverse=True)
    return result


def compute_ride_stats(rides: list[dict[str, Any]]) -> dict[str, Any]:
    total_distance = sum(float(r["distance_km"]) for r in rides)
    total_minutes = sum(int(r["duration_minutes"]) for r in rides)
    motor_rides = [r for r in rides if r["mode"] == "Motor"]
    walk_rides = [r for r in rides if r["mode"] == "Jalan kaki"]
    avg_speed = (total_distance / (total_minutes / 60.0)) if total_minutes > 0 else 0.0

    return {
        "totalDistanceKm": round(total_distance, 1),
        "totalDurationMinutes": total_minutes,
        "averageSpeedKmh": round(avg_speed, 1),
        "sessionCount": len(rides),
        "motorDistanceKm": round(sum(float(r["distance_km"]) for r in motor_rides), 1),
        "motorSessions": len(motor_rides),
        "walkDistanceKm": round(sum(float(r["distance_km"]) for r in walk_rides), 1),
        "walkSessions": len(walk_rides),
    }


def compute_chart_buckets(
    rides: list[dict[str, Any]],
    period: str,
    now: datetime | None = None,
) -> list[dict[str, Any]]:
    ref = now or datetime.now()
    today_start = start_of_day(ref)

    if period == "7 hari":
        buckets: list[dict[str, Any]] = []
        for idx in range(7):
            days_ago = 6 - idx
            day_dt = today_start - timedelta(days=days_ago)
            buckets.append({
                "label": DAY_LABELS_ID[day_dt.weekday()],
                "day_dt": day_dt,
                "distanceKm": 0.0,
                "isHighlighted": days_ago == 0,
            })

        for ride in rides:
            dt = parse_local_date(ride["date_iso"])
            if dt is None:
                continue
            r_day = start_of_day(dt)
            for b in buckets:
                if b["day_dt"] == r_day:
                    b["distanceKm"] += float(ride["distance_km"])
                    break

        max_dist = max((b["distanceKm"] for b in buckets), default=0.0)
        return [
            {
                "label": b["label"],
                "distanceKm": round(b["distanceKm"], 1),
                "heightPercent": 4 if b["distanceKm"] <= 0 else max(10, round((b["distanceKm"] / max_dist) * 100)),
                "isHighlighted": b["isHighlighted"],
            }
            for b in buckets
        ]

    # 30-day 6 buckets of 5 days
    buckets_30: list[dict[str, Any]] = []
    for idx in range(6):
        end_days_ago = (5 - idx) * 5
        start_days_ago = end_days_ago + 4
        end_dt = today_start - timedelta(days=end_days_ago)
        start_dt = today_start - timedelta(days=start_days_ago)
        label = "5h ini" if idx == 5 else f"{end_dt.day} {MONTH_LABELS_ID[end_dt.month - 1]}"
        buckets_30.append({
            "label": label,
            "start_dt": start_dt,
            "end_dt": end_dt,
            "distanceKm": 0.0,
            "isHighlighted": idx == 5,
        })

    for ride in rides:
        dt = parse_local_date(ride["date_iso"])
        if dt is None:
            continue
        r_day = start_of_day(dt)
        for b in buckets_30:
            if b["start_dt"] <= r_day <= b["end_dt"]:
                b["distanceKm"] += float(ride["distance_km"])
                break

    max_dist = max((b["distanceKm"] for b in buckets_30), default=0.0)
    return [
        {
            "label": b["label"],
            "distanceKm": round(b["distanceKm"], 1),
            "heightPercent": 4 if b["distanceKm"] <= 0 else max(10, round((b["distanceKm"] / max_dist) * 100)),
            "isHighlighted": b["isHighlighted"],
        }
        for b in buckets_30
    ]


def compute_maintenance_status(
    items: list[dict[str, Any]],
    current_odometer: int,
    now: datetime | None = None,
) -> list[dict[str, Any]]:
    today_start = start_of_day(now or datetime.now())
    computed: list[dict[str, Any]] = []

    for item in items:
        used_km = max(0, current_odometer - int(item["last_service_odometer"]))
        interval_km = int(item["interval_km"])
        interval_days = int(item["interval_days"])
        remaining_km = interval_km - used_km

        last_dt = parse_local_date(item["last_service_date"])
        elapsed_days = max(0, (today_start - start_of_day(last_dt)).days) if last_dt else 0
        remaining_days = interval_days - elapsed_days

        km_ratio = used_km / interval_km if interval_km > 0 else 0.0
        day_ratio = elapsed_days / interval_days if interval_days > 0 else 0.0
        progress_percent = min(100, max(0, round(max(km_ratio, day_ratio) * 100)))

        if remaining_km <= 0 or remaining_days <= 0:
            state_label = "Perlu servis"
            tone = "red"
        elif progress_percent >= 80 or remaining_km <= 250 or remaining_days <= 7:
            state_label = "Segera servis"
            tone = "amber"
        else:
            state_label = "Aman"
            tone = "green"

        computed.append({
            **item,
            "usedKm": used_km,
            "remainingKm": remaining_km,
            "remainingDays": remaining_days,
            "progressPercent": progress_percent,
            "stateLabel": state_label,
            "tone": tone,
        })

    return computed


def compute_fuel_metrics(
    fuel_logs: list[dict[str, Any]],
    rides: list[dict[str, Any]],
    now: datetime | None = None,
) -> dict[str, Any]:
    today_start = start_of_day(now or datetime.now())
    min_30 = today_start - timedelta(days=29)

    sorted_asc = sorted(fuel_logs, key=lambda x: int(x["odometer_km"]))
    total_liters = sum(float(log["liters"]) for log in sorted_asc)

    monthly_cost = 0
    for log in fuel_logs:
        dt = parse_local_date(log["date"])
        if dt and min_30 <= start_of_day(dt) <= today_start:
            monthly_cost += int(log["total_cost_idr"])

    avg_kml = 0.0
    cost_per_km = 0

    if len(sorted_asc) >= 2:
        span = int(sorted_asc[-1]["odometer_km"]) - int(sorted_asc[0]["odometer_km"])
        liters_used = sum(float(log["liters"]) for log in sorted_asc[1:])
        cost_used = sum(int(log["total_cost_idr"]) for log in sorted_asc[1:])
        if span > 0 and liters_used > 0:
            avg_kml = round(span / liters_used, 1)
            cost_per_km = round(cost_used / span)
    elif len(sorted_asc) == 1:
        motor_km = sum(float(r["distance_km"]) for r in rides if r["mode"] == "Motor")
        if motor_km > 0 and float(sorted_asc[0]["liters"]) > 0:
            avg_kml = round(motor_km / float(sorted_asc[0]["liters"]), 1)
            cost_per_km = round(int(sorted_asc[0]["total_cost_idr"]) / motor_km)

    return {
        "averageKmPerLiter": avg_kml,
        "monthlyCostIdr": monthly_cost,
        "costPerKmIdr": cost_per_km,
        "totalLiters": round(total_liters, 2),
    }


def compute_cost_summary(
    fuel_logs: list[dict[str, Any]],
    service_logs: list[dict[str, Any]],
    now: datetime | None = None,
) -> dict[str, Any]:
    today_start = start_of_day(now or datetime.now())
    curr_start = today_start - timedelta(days=29)
    prev_end = curr_start - timedelta(days=1)
    prev_start = curr_start - timedelta(days=30)

    fuel_monthly = 0
    service_monthly = 0
    prev_total = 0
    recent_expenses: list[dict[str, Any]] = []

    for log in fuel_logs:
        dt = parse_local_date(log["date"])
        if dt:
            d = start_of_day(dt)
            if curr_start <= d <= today_start:
                fuel_monthly += int(log["total_cost_idr"])
            elif prev_start <= d <= prev_end:
                prev_total += int(log["total_cost_idr"])
        station_suffix = f" • {log['station']}" if log.get("station") else ""
        recent_expenses.append({
            "id": log["id"],
            "kind": "fuel",
            "title": f"Isi BBM ({log['liters']} L)",
            "date": log["date"],
            "amountIdr": int(log["total_cost_idr"]),
            "subtitle": f"{int(log['odometer_km']):,} km{station_suffix}".replace(",", "."),
        })

    for log in service_logs:
        dt = parse_local_date(log["date"])
        if dt:
            d = start_of_day(dt)
            if curr_start <= d <= today_start:
                service_monthly += int(log["total_cost_idr"])
            elif prev_start <= d <= prev_end:
                prev_total += int(log["total_cost_idr"])
        notes_suffix = f" • {log['notes']}" if log.get("notes") else ""
        recent_expenses.append({
            "id": log["id"],
            "kind": "service",
            "title": f"Servis {log['component_name']}",
            "date": log["date"],
            "amountIdr": int(log["total_cost_idr"]),
            "subtitle": f"{int(log['odometer_km']):,} km{notes_suffix}".replace(",", "."),
        })

    recent_expenses.sort(key=lambda e: e["date"], reverse=True)
    total_monthly = fuel_monthly + service_monthly
    fuel_pct = round((fuel_monthly / total_monthly) * 100) if total_monthly > 0 else 0
    service_pct = (100 - fuel_pct) if total_monthly > 0 else 0
    delta_pct = round(((total_monthly - prev_total) / prev_total) * 100) if prev_total > 0 else None

    return {
        "totalMonthlyIdr": total_monthly,
        "fuelMonthlyIdr": fuel_monthly,
        "serviceMonthlyIdr": service_monthly,
        "fuelPercent": fuel_pct,
        "servicePercent": service_pct,
        "deltaPercentFromPrevMonth": delta_pct,
        "recentExpenses": recent_expenses,
    }


def sanitize_csv_cell(value: str | int | float) -> str:
    """Neutralizes CSV formula injection payloads (=, +, -, @, tab, CR)."""
    raw = str(value)
    if raw and raw[0] in ("=", "+", "-", "@", "\t", "\r"):
        return f"'{raw}"
    return raw


def build_cost_report_csv(
    fuel_logs: list[dict[str, Any]],
    service_logs: list[dict[str, Any]],
    vehicle: dict[str, Any],
    profile: dict[str, Any],
) -> str:
    output = io.StringIO()
    writer = csv.writer(output, lineterminator="\r\n", quoting=csv.QUOTE_ALL)

    writer.writerow([
        sanitize_csv_cell(f"Laporan Biaya {vehicle['name']} ({vehicle['plate_number']})"),
        sanitize_csv_cell(profile["full_name"]),
        "",
        "",
        "",
        "",
    ])
    writer.writerow(["Tanggal", "Kategori", "Deskripsi", "Lokasi / Catatan", "Odometer (km)", "Biaya (IDR)"])

    rows: list[list[Any]] = []
    for log in fuel_logs:
        rows.append([
            log["date"],
            "Bahan Bakar",
            f"Isi {log['liters']} L",
            log.get("station") or "",
            int(log["odometer_km"]),
            int(log["total_cost_idr"]),
        ])
    for log in service_logs:
        rows.append([
            log["date"],
            "Perawatan",
            f"Servis {log['component_name']}",
            log.get("notes") or "",
            int(log["odometer_km"]),
            int(log["total_cost_idr"]),
        ])

    rows.sort(key=lambda r: str(r[0]), reverse=True)
    for row in rows:
        writer.writerow([sanitize_csv_cell(cell) for cell in row])

    return output.getvalue()
