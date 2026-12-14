from datetime import datetime

from app.services.mototrack import (
    build_cost_report_csv,
    compute_chart_buckets,
    compute_cost_summary,
    compute_fuel_metrics,
    compute_maintenance_status,
    compute_ride_stats,
    filter_rides,
    haversine_distance_km,
    parse_number_input,
    sanitize_csv_cell,
    validate_route_points,
)


def test_parse_number_input():
    assert parse_number_input("12.448") == 12448.0
    assert parse_number_input("Rp 54.600") == 54600.0
    assert parse_number_input("4,2 liter") == 4.2
    assert parse_number_input("1.234,56 km") == 1234.56
    assert parse_number_input("") is None
    assert parse_number_input("bukan angka") is None
    assert parse_number_input("12..3") is None


def test_haversine_and_route_validation():
    # ~1.5 km in Jakarta
    pts = [[-6.2000, 106.8200], [-6.2100, 106.8280]]
    dist = haversine_distance_km(pts)
    assert 1.2 < dist < 1.8
    assert haversine_distance_km([[-6.2, 106.8]]) == 0.0

    validated = validate_route_points([[-6.2, 106.8], [999, 106.8], "bad"])
    assert validated == [[-6.2, 106.8]]


def test_filter_rides_multi_vehicle_and_stats():
    now = datetime(2026, 12, 13, 18, 0, 0)
    rides = [
        {"id": "1", "vehicle_id": "v1", "name": "Kampus", "mode": "Motor", "date_iso": "2026-12-13T10:00:00", "distance_km": 10.0, "duration_minutes": 20, "max_speed_kmh": 50},
        {"id": "2", "vehicle_id": "v2", "name": "Kantor", "mode": "Motor", "date_iso": "2026-12-12T08:00:00", "distance_km": 15.0, "duration_minutes": 30, "max_speed_kmh": 55},
        {"id": "3", "vehicle_id": None, "name": "Jalan pagi", "mode": "Jalan kaki", "date_iso": "2026-12-12T06:00:00", "distance_km": 3.0, "duration_minutes": 30, "max_speed_kmh": 6},
    ]

    v1_rides = filter_rides(rides, vehicle_id="v1", mode="Semua", period="7 hari", now=now)
    assert [r["id"] for r in v1_rides] == ["1", "3"]

    stats = compute_ride_stats(v1_rides)
    assert stats["totalDistanceKm"] == 13.0
    assert stats["sessionCount"] == 2
    assert stats["motorSessions"] == 1
    assert stats["walkSessions"] == 1


def test_chart_buckets_and_maintenance():
    now = datetime(2026, 12, 13, 18, 0, 0)
    rides = [{"id": "1", "date_iso": "2026-12-13T10:00:00", "distance_km": 12.5}]
    buckets_7 = compute_chart_buckets(rides, "7 hari", now=now)
    assert len(buckets_7) == 7
    assert buckets_7[-1]["distanceKm"] == 12.5
    assert buckets_7[-1]["isHighlighted"] is True

    buckets_30 = compute_chart_buckets(rides, "30 hari", now=now)
    assert len(buckets_30) == 6
    assert buckets_30[-1]["isHighlighted"] is True

    items = [
        {"id": "oil", "name": "Oli", "interval_km": 2000, "interval_days": 60, "last_service_odometer": 10000, "last_service_date": "2026-12-01"},
        {"id": "brake", "name": "Rem", "interval_km": 4000, "interval_days": 120, "last_service_odometer": 12000, "last_service_date": "2026-12-01"},
    ]
    status = compute_maintenance_status(items, current_odometer=12100, now=now)
    assert status[0]["stateLabel"] == "Perlu servis"
    assert status[0]["tone"] == "red"
    assert status[1]["stateLabel"] == "Aman"
    assert status[1]["tone"] == "green"


def test_fuel_cost_and_csv_security():
    now = datetime(2026, 12, 13, 18, 0, 0)
    fuel_logs = [
        {"id": "f1", "date": "2026-12-01", "odometer_km": 1000, "liters": 4.0, "total_cost_idr": 50000, "station": "=CMD()"},
        {"id": "f2", "date": "2026-12-10", "odometer_km": 1200, "liters": 5.0, "total_cost_idr": 65000, "station": "Pertamina"},
    ]
    service_logs = [
        {"id": "s1", "component_name": "Oli", "date": "2026-12-05", "odometer_km": 1100, "total_cost_idr": 85000, "notes": "+SUM(1,2)"}
    ]
    metrics = compute_fuel_metrics(fuel_logs, [], now=now)
    assert metrics["averageKmPerLiter"] == 40.0
    assert metrics["monthlyCostIdr"] == 115000

    summary = compute_cost_summary(fuel_logs, service_logs, now=now)
    assert summary["totalMonthlyIdr"] == 200000
    assert summary["fuelPercent"] + summary["servicePercent"] == 100

    assert sanitize_csv_cell("=1+1") == "'=1+1"
    assert sanitize_csv_cell("@TEST") == "'@TEST"

    csv_text = build_cost_report_csv(
        fuel_logs,
        service_logs,
        {"name": "Vario", "plate_number": "B 1234 XY"},
        {"full_name": "=Evil"},
    )
    assert "'=Evil" in csv_text
    assert "'=CMD()" in csv_text
    assert "'+SUM(1,2)" in csv_text
