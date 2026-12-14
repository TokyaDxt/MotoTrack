from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any


def get_connection(db_path: Path) -> sqlite3.Connection:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_path), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA journal_mode = WAL;")
    return conn


SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS profiles (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    full_name TEXT NOT NULL,
    email TEXT NOT NULL,
    active_vehicle_id TEXT NOT NULL,
    service_reminders_enabled INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS vehicles (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    plate_number TEXT NOT NULL,
    vehicle_type TEXT NOT NULL DEFAULT 'Motor',
    odometer_km INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rides (
    id TEXT PRIMARY KEY,
    vehicle_id TEXT REFERENCES vehicles(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    mode TEXT NOT NULL CHECK (mode IN ('Motor', 'Jalan kaki')),
    date_iso TEXT NOT NULL,
    distance_km REAL NOT NULL,
    duration_minutes INTEGER NOT NULL,
    max_speed_kmh REAL NOT NULL,
    notes TEXT,
    route_points_json TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS maintenance_components (
    id TEXT PRIMARY KEY,
    vehicle_id TEXT NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
    icon_key TEXT NOT NULL CHECK (icon_key IN ('oil', 'brake', 'chain')),
    name TEXT NOT NULL,
    interval_km INTEGER NOT NULL,
    interval_days INTEGER NOT NULL,
    last_service_odometer INTEGER NOT NULL,
    last_service_date TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS fuel_logs (
    id TEXT PRIMARY KEY,
    vehicle_id TEXT NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    odometer_km INTEGER NOT NULL,
    liters REAL NOT NULL,
    total_cost_idr INTEGER NOT NULL,
    station TEXT
);

CREATE TABLE IF NOT EXISTS service_logs (
    id TEXT PRIMARY KEY,
    vehicle_id TEXT NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
    component_id TEXT NOT NULL REFERENCES maintenance_components(id) ON DELETE CASCADE,
    component_name TEXT NOT NULL,
    date TEXT NOT NULL,
    odometer_km INTEGER NOT NULL,
    total_cost_idr INTEGER NOT NULL,
    notes TEXT
);

CREATE TABLE IF NOT EXISTS active_trips (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    vehicle_id TEXT REFERENCES vehicles(id) ON DELETE SET NULL,
    mode TEXT NOT NULL CHECK (mode IN ('Motor', 'Jalan kaki')),
    route_name TEXT NOT NULL,
    started_at_ms INTEGER NOT NULL,
    points_json TEXT NOT NULL DEFAULT '[]'
);
"""


def _dt_offset(base: datetime, days_ago: int, hour: int, minute: int) -> str:
    d = (base - timedelta(days=days_ago)).replace(hour=hour, minute=minute, second=0, microsecond=0)
    return d.strftime("%Y-%m-%dT%H:%M:%S")


def _day_offset(base: datetime, days_ago: int) -> str:
    return (base - timedelta(days=days_ago)).strftime("%Y-%m-%d")


def init_db(db_path: Path, reference_date: datetime | None = None) -> None:
    with get_connection(db_path) as conn:
        conn.executescript(SCHEMA_SQL)
        count = conn.execute("SELECT COUNT(*) FROM vehicles").fetchone()[0]
        if count == 0:
            seed_database(conn, reference_date or datetime.now())
        conn.commit()


def reset_database(db_path: Path, reference_date: datetime | None = None) -> None:
    with get_connection(db_path) as conn:
        conn.executescript(SCHEMA_SQL)
        conn.execute("DELETE FROM active_trips")
        conn.execute("DELETE FROM service_logs")
        conn.execute("DELETE FROM fuel_logs")
        conn.execute("DELETE FROM maintenance_components")
        conn.execute("DELETE FROM rides")
        conn.execute("DELETE FROM vehicles")
        conn.execute("DELETE FROM profiles")
        seed_database(conn, reference_date or datetime.now())
        conn.commit()


def seed_database(conn: sqlite3.Connection, ref: datetime) -> None:
    # Seed 2 vehicles to showcase Multi-Vehicle management
    vehicles = [
        ("veh-vario", "Honda Vario 160", "B 4821 SKT", "Skutik 160cc", 12448, _day_offset(ref, 120)),
        ("veh-nmax", "Yamaha NMAX 155", "B 6190 VTR", "Skutik 155cc", 5820, _day_offset(ref, 60)),
    ]
    conn.executemany(
        "INSERT INTO vehicles (id, name, plate_number, vehicle_type, odometer_km, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        vehicles,
    )

    conn.execute(
        "INSERT INTO profiles (id, full_name, email, active_vehicle_id, service_reminders_enabled) VALUES (1, ?, ?, ?, 1)",
        ("Adit Ramadhan", "adit.r@email.com", "veh-vario"),
    )

    # Real Jakarta coordinates for interactive Leaflet routes
    route_kampus_rumah = json.dumps([
        [-6.2297, 106.8295],
        [-6.2241, 106.8229],
        [-6.2156, 106.8195],
        [-6.2088, 106.8220],
        [-6.1972, 106.8235],
        [-6.1885, 106.8260],
    ])
    route_taman = json.dumps([
        [-6.1995, 106.8327],
        [-6.2008, 106.8355],
        [-6.2022, 106.8340],
        [-6.2011, 106.8312],
        [-6.1995, 106.8327],
    ])
    route_berangkat = json.dumps([
        [-6.1885, 106.8260],
        [-6.1972, 106.8235],
        [-6.2125, 106.8208],
        [-6.2297, 106.8295],
    ])
    route_nmax = json.dumps([
        [-6.1754, 106.8272],
        [-6.1865, 106.8371],
        [-6.2041, 106.8452],
        [-6.2146, 106.8451],
    ])

    rides = [
        ("ride-1", "veh-vario", "Pulang dari kampus", "Motor", _dt_offset(ref, 0, 17, 42), 12.8, 28, 52.0, "Lancar via Jl. Sudirman", route_kampus_rumah),
        ("ride-2", None, "Jalan sore Taman Suropati", "Jalan kaki", _dt_offset(ref, 1, 16, 10), 3.2, 42, 5.8, "Jogging ringan sore", route_taman),
        ("ride-3", "veh-vario", "Berangkat ke kampus", "Motor", _dt_offset(ref, 1, 7, 18), 11.9, 25, 54.0, None, route_berangkat),
        ("ride-4", "veh-vario", "Belanja ke pasar", "Motor", _dt_offset(ref, 2, 9, 15), 9.4, 21, 46.0, None, route_kampus_rumah),
        ("ride-5", "veh-vario", "Ke perpustakaan pusat", "Motor", _dt_offset(ref, 3, 13, 40), 16.5, 35, 56.0, None, route_berangkat),
        ("ride-6", None, "Jalan pagi akhir pekan", "Jalan kaki", _dt_offset(ref, 4, 6, 30), 4.4, 52, 6.1, None, route_taman),
        ("ride-7", "veh-vario", "Kopi sore & bengkel", "Motor", _dt_offset(ref, 5, 15, 20), 15.8, 31, 50.0, None, route_kampus_rumah),
        ("ride-8", "veh-vario", "Rute kampus - kos", "Motor", _dt_offset(ref, 6, 8, 5), 12.4, 26, 49.0, None, route_berangkat),
        ("ride-9", "veh-vario", "Kunjungan keluarga", "Motor", _dt_offset(ref, 12, 10, 15), 42.6, 74, 64.0, None, route_kampus_rumah),
        ("ride-10", "veh-nmax", "Touring santai Monas - Tebet", "Motor", _dt_offset(ref, 2, 11, 20), 18.4, 34, 62.0, "Rute akhir pekan", route_nmax),
        ("ride-11", "veh-nmax", "Ke kantor pusat", "Motor", _dt_offset(ref, 5, 8, 10), 14.2, 29, 55.0, None, route_nmax),
    ]
    conn.executemany(
        """
        INSERT INTO rides (id, vehicle_id, name, mode, date_iso, distance_km, duration_minutes, max_speed_kmh, notes, route_points_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        rides,
    )

    maintenance = [
        ("maint-vario-oil", "veh-vario", "oil", "Oli mesin", 2000, 60, 10596, _day_offset(ref, 55)),
        ("maint-vario-brake", "veh-vario", "brake", "Kampas rem", 4000, 120, 9688, _day_offset(ref, 72)),
        ("maint-vario-chain", "veh-vario", "chain", "V-Belt & CVT", 3500, 90, 10368, _day_offset(ref, 18)),
        ("maint-nmax-oil", "veh-nmax", "oil", "Oli mesin", 2500, 60, 4400, _day_offset(ref, 24)),
        ("maint-nmax-brake", "veh-nmax", "brake", "Kampas rem", 4500, 120, 3200, _day_offset(ref, 40)),
        ("maint-nmax-chain", "veh-nmax", "chain", "V-Belt & CVT", 4000, 90, 3500, _day_offset(ref, 30)),
    ]
    conn.executemany(
        """
        INSERT INTO maintenance_components (id, vehicle_id, icon_key, name, interval_km, interval_days, last_service_odometer, last_service_date)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        maintenance,
    )

    fuel_logs = [
        ("fuel-1", "veh-vario", _day_offset(ref, 2), 12448, 4.2, 54600, "Pertamina Jl. Sudirman"),
        ("fuel-2", "veh-vario", _day_offset(ref, 10), 12269, 4.6, 59800, "Pertamina Ahmad Yani"),
        ("fuel-3", "veh-vario", _day_offset(ref, 19), 12071, 4.1, 53300, "Shell Gatot Subroto"),
        ("fuel-4", "veh-vario", _day_offset(ref, 28), 11898, 4.4, 57200, "Pertamina Jl. Sudirman"),
        ("fuel-5", "veh-nmax", _day_offset(ref, 3), 5820, 5.1, 66300, "Pertamina Kuningan"),
        ("fuel-6", "veh-nmax", _day_offset(ref, 16), 5610, 5.0, 65000, "Shell Menteng"),
    ]
    conn.executemany(
        """
        INSERT INTO fuel_logs (id, vehicle_id, date, odometer_km, liters, total_cost_idr, station)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        fuel_logs,
    )

    service_logs = [
        ("svc-1", "veh-vario", "maint-vario-chain", "V-Belt & CVT", _day_offset(ref, 18), 10368, 85000, "Pembersihan CVT & pelumasan"),
        ("svc-2", "veh-vario", "maint-vario-oil", "Oli mesin", _day_offset(ref, 55), 10596, 95000, "Ganti oli SPX2 + cek filter"),
        ("svc-3", "veh-nmax", "maint-nmax-oil", "Oli mesin", _day_offset(ref, 24), 4400, 110000, "Yamalube Super Matic"),
    ]
    conn.executemany(
        """
        INSERT INTO service_logs (id, vehicle_id, component_id, component_name, date, odometer_km, total_cost_idr, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        service_logs,
    )


def row_to_dict(row: sqlite3.Row | None) -> dict[str, Any] | None:
    if row is None:
        return None
    return dict(row)
