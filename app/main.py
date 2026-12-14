from __future__ import annotations

import json
import re
import time
import uuid
from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path
from typing import Any, Literal

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.responses import HTMLResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from pydantic import BaseModel, Field, field_validator

from app.config import get_db_path
from app.db import get_connection, init_db, reset_database, row_to_dict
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
    validate_route_points,
)

APP_DIR = Path(__file__).resolve().parent


def _uid(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:8]}"


class CreateVehicleRequest(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    plate_number: str = Field(min_length=3, max_length=24)
    vehicle_type: str = Field(default="Motor", min_length=2, max_length=40)
    odometer_km: str | int | float = 0

    @field_validator("name", "plate_number", "vehicle_type")
    @classmethod
    def strip_text(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Kolom tidak boleh kosong.")
        return cleaned


class UpdateProfileRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=80)
    email: str = Field(min_length=5, max_length=120)
    vehicle_name: str = Field(min_length=2, max_length=80)
    plate_number: str = Field(min_length=3, max_length=24)
    odometer_km: str | int | float

    @field_validator("email")
    @classmethod
    def check_email(cls, v: str) -> str:
        cleaned = v.strip()
        if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", cleaned):
            raise ValueError("Format email tidak valid.")
        return cleaned


class CreateRideRequest(BaseModel):
    mode: Literal["Motor", "Jalan kaki"]
    name: str = Field(min_length=2, max_length=120)
    distance_km: str | int | float
    duration_minutes: str | int | float
    max_speed_kmh: str | int | float
    notes: str | None = Field(default=None, max_length=300)
    route_points: list[list[float]] = Field(default_factory=list)


class StartTripRequest(BaseModel):
    mode: Literal["Motor", "Jalan kaki"]
    route_name: str = Field(default="", max_length=120)
    initial_point: list[float] | None = None


class AddTripPointRequest(BaseModel):
    lat: float = Field(ge=-90.0, le=90.0)
    lng: float = Field(ge=-180.0, le=180.0)


class FinishTripRequest(BaseModel):
    name: str | None = Field(default=None, max_length=120)
    distance_km: str | int | float | None = None
    duration_minutes: str | int | float | None = None
    max_speed_kmh: str | int | float | None = None
    notes: str | None = Field(default=None, max_length=300)


class CreateFuelRequest(BaseModel):
    odometer_km: str | int | float
    liters: str | int | float
    total_cost_idr: str | int | float
    station: str | None = Field(default=None, max_length=120)


class CreateServiceRequest(BaseModel):
    component_id: str = Field(min_length=2, max_length=80)
    odometer_km: str | int | float
    total_cost_idr: str | int | float
    notes: str | None = Field(default=None, max_length=300)


def _hydrate_state(
    db_path: Path,
    *,
    mode: str = "Semua",
    period: str = "7 hari",
    search: str = "",
) -> dict[str, Any]:
    with get_connection(db_path) as conn:
        profile_row = row_to_dict(conn.execute("SELECT * FROM profiles WHERE id = 1").fetchone())
        vehicle_rows = [
            dict(r) for r in conn.execute("SELECT * FROM vehicles ORDER BY created_at ASC").fetchall()
        ]
        if not profile_row or not vehicle_rows:
            raise HTTPException(status_code=500, detail="Data profil atau kendaraan tidak tersedia.")

        active_vehicle = next(
            (v for v in vehicle_rows if v["id"] == profile_row["active_vehicle_id"]),
            vehicle_rows[0],
        )
        active_vid = active_vehicle["id"]

        ride_rows = []
        for r in conn.execute("SELECT * FROM rides ORDER BY date_iso DESC, rowid DESC").fetchall():
            d = dict(r)
            try:
                d["route_points"] = json.loads(d.pop("route_points_json", "[]") or "[]")
            except json.JSONDecodeError:
                d["route_points"] = []
            ride_rows.append(d)

        maint_rows = [
            dict(r)
            for r in conn.execute(
                "SELECT * FROM maintenance_components WHERE vehicle_id = ? ORDER BY id ASC",
                (active_vid,),
            ).fetchall()
        ]
        fuel_rows = [
            dict(r)
            for r in conn.execute(
                "SELECT * FROM fuel_logs WHERE vehicle_id = ? ORDER BY odometer_km DESC",
                (active_vid,),
            ).fetchall()
        ]
        service_rows = [
            dict(r)
            for r in conn.execute(
                "SELECT * FROM service_logs WHERE vehicle_id = ? ORDER BY date DESC",
                (active_vid,),
            ).fetchall()
        ]

        active_trip_row = row_to_dict(
            conn.execute("SELECT * FROM active_trips WHERE id = 1").fetchone()
        )
        if active_trip_row:
            try:
                active_trip_row["points"] = json.loads(
                    active_trip_row.pop("points_json", "[]") or "[]"
                )
            except json.JSONDecodeError:
                active_trip_row["points"] = []

    now = datetime.now()
    filtered_rides = filter_rides(
        ride_rows,
        vehicle_id=active_vid,
        mode=mode,
        period=period,
        search=search,
        now=now,
    )
    all_vehicle_rides = filter_rides(ride_rows, vehicle_id=active_vid, mode="Semua", now=now)
    monthly_rides = filter_rides(
        ride_rows, vehicle_id=active_vid, mode="Semua", period="30 hari", now=now
    )

    return {
        "profile": {
            "full_name": profile_row["full_name"],
            "email": profile_row["email"],
            "active_vehicle_id": active_vid,
            "service_reminders_enabled": bool(profile_row["service_reminders_enabled"]),
        },
        "vehicles": vehicle_rows,
        "activeVehicle": active_vehicle,
        "rides": all_vehicle_rides,
        "filteredRides": filtered_rides,
        "dashboardStats": compute_ride_stats(filtered_rides),
        "monthlyStats": compute_ride_stats(monthly_rides),
        "chartBuckets": compute_chart_buckets(filtered_rides, period, now=now),
        "maintenance": compute_maintenance_status(
            maint_rows, int(active_vehicle["odometer_km"]), now=now
        ),
        "fuelLogs": fuel_rows,
        "serviceLogs": service_rows,
        "fuelMetrics": compute_fuel_metrics(fuel_rows, all_vehicle_rides, now=now),
        "costSummary": compute_cost_summary(fuel_rows, service_rows, now=now),
        "activeTrip": active_trip_row,
    }


def create_app(db_path: Path | None = None) -> FastAPI:
    resolved_db = db_path or get_db_path()

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        init_db(resolved_db)
        yield

    application = FastAPI(
        title="MotoTrack Python",
        description="Multi-vehicle mobility, GPS route tracking, maintenance, fuel & cost dashboard.",
        version="1.0.0",
        lifespan=lifespan,
    )

    templates = Jinja2Templates(directory=str(APP_DIR / "templates"))
    application.mount("/static", StaticFiles(directory=str(APP_DIR / "static")), name="static")

    @application.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok", "app": "MotoTrack", "version": "1.0.0"}

    @application.get("/", response_class=HTMLResponse)
    def index(request: Request) -> HTMLResponse:
        return templates.TemplateResponse(request, "index.html")

    @application.get("/api/state")
    def get_state(
        mode: str = Query(default="Semua"),
        period: str = Query(default="7 hari"),
        search: str = Query(default=""),
    ) -> dict[str, Any]:
        safe_mode = mode if mode in ("Semua", "Motor", "Jalan kaki") else "Semua"
        safe_period = period if period in ("7 hari", "30 hari") else "7 hari"
        return _hydrate_state(resolved_db, mode=safe_mode, period=safe_period, search=search)

    @application.post("/api/vehicles", status_code=201)
    def create_vehicle(payload: CreateVehicleRequest) -> dict[str, Any]:
        odo = parse_number_input(payload.odometer_km)
        if odo is None or odo < 0 or odo > 999999:
            raise HTTPException(status_code=422, detail="Odometer harus antara 0 sampai 999.999 km.")

        vid = _uid("veh")
        today = datetime.now().strftime("%Y-%m-%d")
        odo_int = round(odo)
        with get_connection(resolved_db) as conn:
            conn.execute(
                "INSERT INTO vehicles (id, name, plate_number, vehicle_type, odometer_km, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                (vid, payload.name, payload.plate_number.upper(), payload.vehicle_type, odo_int, today),
            )
            default_components = [
                (_uid("maint"), vid, "oil", "Oli mesin", 2000, 60, odo_int, today),
                (_uid("maint"), vid, "brake", "Kampas rem", 4000, 120, odo_int, today),
                (_uid("maint"), vid, "chain", "V-Belt & Rantai", 3500, 90, odo_int, today),
            ]
            conn.executemany(
                """
                INSERT INTO maintenance_components
                (id, vehicle_id, icon_key, name, interval_km, interval_days, last_service_odometer, last_service_date)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                default_components,
            )
            conn.execute("UPDATE profiles SET active_vehicle_id = ? WHERE id = 1", (vid,))
            conn.commit()
        return {"ok": True, "vehicle_id": vid}

    @application.patch("/api/vehicles/{vehicle_id}/select")
    def select_vehicle(vehicle_id: str) -> dict[str, Any]:
        with get_connection(resolved_db) as conn:
            found = conn.execute("SELECT id FROM vehicles WHERE id = ?", (vehicle_id,)).fetchone()
            if not found:
                raise HTTPException(status_code=404, detail="Kendaraan tidak ditemukan.")
            conn.execute("UPDATE profiles SET active_vehicle_id = ? WHERE id = 1", (vehicle_id,))
            conn.commit()
        return {"ok": True, "active_vehicle_id": vehicle_id}

    @application.delete("/api/vehicles/{vehicle_id}")
    def delete_vehicle(vehicle_id: str) -> dict[str, Any]:
        with get_connection(resolved_db) as conn:
            vehicles = [dict(r) for r in conn.execute("SELECT id FROM vehicles").fetchall()]
            if len(vehicles) <= 1:
                raise HTTPException(
                    status_code=400, detail="Minimal satu kendaraan harus dipertahankan."
                )
            if not any(v["id"] == vehicle_id for v in vehicles):
                raise HTTPException(status_code=404, detail="Kendaraan tidak ditemukan.")
            conn.execute("DELETE FROM vehicles WHERE id = ?", (vehicle_id,))
            remaining = conn.execute("SELECT id FROM vehicles ORDER BY created_at ASC").fetchone()
            conn.execute(
                "UPDATE profiles SET active_vehicle_id = ? WHERE id = 1 AND active_vehicle_id = ?",
                (remaining["id"], vehicle_id),
            )
            conn.commit()
        return {"ok": True}

    @application.post("/api/rides", status_code=201)
    def create_ride(payload: CreateRideRequest) -> dict[str, Any]:
        dist = parse_number_input(payload.distance_km)
        dur = parse_number_input(payload.duration_minutes)
        spd = parse_number_input(payload.max_speed_kmh)

        if dist is None or dist <= 0 or dist > 2000:
            raise HTTPException(status_code=422, detail="Jarak harus antara 0,1 sampai 2.000 km.")
        if dur is None or dur <= 0 or dur > 1440:
            raise HTTPException(status_code=422, detail="Durasi harus antara 1 sampai 1.440 menit.")
        if spd is None or spd <= 0 or spd > 250:
            raise HTTPException(status_code=422, detail="Kecepatan maks. harus 1 sampai 250 km/j.")

        points = validate_route_points(payload.route_points)
        ride_id = _uid("ride")
        now_iso = datetime.now().strftime("%Y-%m-%dT%H:%M:%S")

        with get_connection(resolved_db) as conn:
            profile = conn.execute("SELECT active_vehicle_id FROM profiles WHERE id = 1").fetchone()
            active_vid = profile["active_vehicle_id"] if profile else None
            veh_id = active_vid if payload.mode == "Motor" else None

            conn.execute(
                """
                INSERT INTO rides (id, vehicle_id, name, mode, date_iso, distance_km, duration_minutes, max_speed_kmh, notes, route_points_json)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    ride_id,
                    veh_id,
                    payload.name.strip(),
                    payload.mode,
                    now_iso,
                    round(dist, 1),
                    round(dur),
                    round(spd, 1),
                    payload.notes.strip() if payload.notes else None,
                    json.dumps(points),
                ),
            )
            if veh_id:
                conn.execute(
                    "UPDATE vehicles SET odometer_km = odometer_km + ? WHERE id = ?",
                    (round(dist), veh_id),
                )
            conn.commit()

        return {"ok": True, "id": ride_id}

    @application.delete("/api/rides/{ride_id}")
    def delete_ride(ride_id: str) -> dict[str, Any]:
        with get_connection(resolved_db) as conn:
            cur = conn.execute("DELETE FROM rides WHERE id = ?", (ride_id,))
            if cur.rowcount == 0:
                raise HTTPException(status_code=404, detail="Perjalanan tidak ditemukan.")
            conn.commit()
        return {"ok": True}

    @application.post("/api/active-trip/start")
    def start_active_trip(payload: StartTripRequest) -> dict[str, Any]:
        route_name = payload.route_name.strip() or (
            "Perjalanan motor" if payload.mode == "Motor" else "Jalan kaki"
        )
        points = validate_route_points([payload.initial_point] if payload.initial_point else [])
        now_ms = int(time.time() * 1000)

        with get_connection(resolved_db) as conn:
            profile = conn.execute("SELECT active_vehicle_id FROM profiles WHERE id = 1").fetchone()
            veh_id = profile["active_vehicle_id"] if (profile and payload.mode == "Motor") else None
            conn.execute("DELETE FROM active_trips")
            conn.execute(
                """
                INSERT INTO active_trips (id, vehicle_id, mode, route_name, started_at_ms, points_json)
                VALUES (1, ?, ?, ?, ?, ?)
                """,
                (veh_id, payload.mode, route_name, now_ms, json.dumps(points)),
            )
            conn.commit()
        return {"ok": True}

    @application.post("/api/active-trip/point")
    def add_active_trip_point(payload: AddTripPointRequest) -> dict[str, Any]:
        with get_connection(resolved_db) as conn:
            trip = conn.execute("SELECT points_json FROM active_trips WHERE id = 1").fetchone()
            if not trip:
                raise HTTPException(status_code=404, detail="Tidak ada perjalanan aktif.")
            points = json.loads(trip["points_json"] or "[]")
            points.append([round(payload.lat, 6), round(payload.lng, 6)])
            conn.execute(
                "UPDATE active_trips SET points_json = ? WHERE id = 1",
                (json.dumps(points),),
            )
            conn.commit()
        return {"ok": True, "point_count": len(points), "distance_km": haversine_distance_km(points)}

    @application.post("/api/active-trip/cancel")
    def cancel_active_trip() -> dict[str, Any]:
        with get_connection(resolved_db) as conn:
            conn.execute("DELETE FROM active_trips")
            conn.commit()
        return {"ok": True}

    @application.post("/api/active-trip/finish")
    def finish_active_trip(payload: FinishTripRequest) -> dict[str, Any]:
        with get_connection(resolved_db) as conn:
            trip = row_to_dict(conn.execute("SELECT * FROM active_trips WHERE id = 1").fetchone())
            if not trip:
                raise HTTPException(status_code=404, detail="Tidak ada perjalanan aktif.")

            points = json.loads(trip.get("points_json") or "[]")
            gps_dist = haversine_distance_km(points)
            dist = (
                parse_number_input(payload.distance_km)
                if payload.distance_km is not None
                else (gps_dist if gps_dist > 0 else 1.0)
            )
            elapsed_mins = max(1, round((int(time.time() * 1000) - int(trip["started_at_ms"])) / 60000))
            dur = (
                parse_number_input(payload.duration_minutes)
                if payload.duration_minutes is not None
                else elapsed_mins
            )
            spd = (
                parse_number_input(payload.max_speed_kmh)
                if payload.max_speed_kmh is not None
                else (45.0 if trip["mode"] == "Motor" else 5.5)
            )

            if dist is None or dist <= 0 or dist > 2000:
                raise HTTPException(status_code=422, detail="Jarak harus antara 0,1 sampai 2.000 km.")
            if dur is None or dur <= 0 or dur > 1440:
                raise HTTPException(status_code=422, detail="Durasi harus antara 1 sampai 1.440 menit.")
            if spd is None or spd <= 0 or spd > 250:
                raise HTTPException(status_code=422, detail="Kecepatan maks. harus 1 sampai 250 km/j.")

            ride_id = _uid("ride")
            ride_name = (payload.name or trip["route_name"]).strip()
            now_iso = datetime.now().strftime("%Y-%m-%dT%H:%M:%S")
            veh_id = trip["vehicle_id"] if trip["mode"] == "Motor" else None

            conn.execute(
                """
                INSERT INTO rides (id, vehicle_id, name, mode, date_iso, distance_km, duration_minutes, max_speed_kmh, notes, route_points_json)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    ride_id,
                    veh_id,
                    ride_name,
                    trip["mode"],
                    now_iso,
                    round(dist, 1),
                    round(dur),
                    round(spd, 1),
                    payload.notes.strip() if payload.notes else None,
                    json.dumps(points),
                ),
            )
            if veh_id:
                conn.execute(
                    "UPDATE vehicles SET odometer_km = odometer_km + ? WHERE id = ?",
                    (round(dist), veh_id),
                )
            conn.execute("DELETE FROM active_trips")
            conn.commit()
        return {"ok": True, "id": ride_id}

    @application.post("/api/fuel", status_code=201)
    def create_fuel_log(payload: CreateFuelRequest) -> dict[str, Any]:
        odo = parse_number_input(payload.odometer_km)
        liters = parse_number_input(payload.liters)
        cost = parse_number_input(payload.total_cost_idr)

        if odo is None or odo < 0 or odo > 999999:
            raise HTTPException(status_code=422, detail="Odometer tidak valid.")
        if liters is None or liters <= 0 or liters > 100:
            raise HTTPException(status_code=422, detail="Volume BBM harus 0,1 sampai 100 liter.")
        if cost is None or cost < 0 or cost > 50_000_000:
            raise HTTPException(status_code=422, detail="Total biaya BBM tidak valid.")

        fuel_id = _uid("fuel")
        today = datetime.now().strftime("%Y-%m-%d")

        with get_connection(resolved_db) as conn:
            profile = conn.execute("SELECT active_vehicle_id FROM profiles WHERE id = 1").fetchone()
            vid = profile["active_vehicle_id"]
            conn.execute(
                """
                INSERT INTO fuel_logs (id, vehicle_id, date, odometer_km, liters, total_cost_idr, station)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    fuel_id,
                    vid,
                    today,
                    round(odo),
                    round(liters, 2),
                    round(cost),
                    payload.station.strip() if payload.station else None,
                ),
            )
            conn.execute(
                "UPDATE vehicles SET odometer_km = MAX(odometer_km, ?) WHERE id = ?",
                (round(odo), vid),
            )
            conn.commit()

        return {"ok": True, "id": fuel_id}

    @application.delete("/api/fuel/{fuel_id}")
    def delete_fuel_log(fuel_id: str) -> dict[str, Any]:
        with get_connection(resolved_db) as conn:
            cur = conn.execute("DELETE FROM fuel_logs WHERE id = ?", (fuel_id,))
            if cur.rowcount == 0:
                raise HTTPException(status_code=404, detail="Catatan BBM tidak ditemukan.")
            conn.commit()
        return {"ok": True}

    @application.post("/api/service", status_code=201)
    def create_service_log(payload: CreateServiceRequest) -> dict[str, Any]:
        odo = parse_number_input(payload.odometer_km)
        cost = parse_number_input(payload.total_cost_idr)
        if odo is None or odo < 0 or odo > 999999:
            raise HTTPException(status_code=422, detail="Odometer servis tidak valid.")
        if cost is None or cost < 0 or cost > 100_000_000:
            raise HTTPException(status_code=422, detail="Biaya servis tidak valid.")

        svc_id = _uid("svc")
        today = datetime.now().strftime("%Y-%m-%d")

        with get_connection(resolved_db) as conn:
            comp = conn.execute(
                "SELECT * FROM maintenance_components WHERE id = ?",
                (payload.component_id,),
            ).fetchone()
            if not comp:
                raise HTTPException(status_code=404, detail="Komponen perawatan tidak ditemukan.")

            conn.execute(
                """
                UPDATE maintenance_components
                SET last_service_odometer = ?, last_service_date = ?
                WHERE id = ?
                """,
                (round(odo), today, payload.component_id),
            )
            conn.execute(
                """
                INSERT INTO service_logs (id, vehicle_id, component_id, component_name, date, odometer_km, total_cost_idr, notes)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    svc_id,
                    comp["vehicle_id"],
                    comp["id"],
                    comp["name"],
                    today,
                    round(odo),
                    round(cost),
                    payload.notes.strip() if payload.notes else None,
                ),
            )
            conn.execute(
                "UPDATE vehicles SET odometer_km = MAX(odometer_km, ?) WHERE id = ?",
                (round(odo), comp["vehicle_id"]),
            )
            conn.commit()

        return {"ok": True, "id": svc_id}

    @application.delete("/api/service/{service_id}")
    def delete_service_log(service_id: str) -> dict[str, Any]:
        with get_connection(resolved_db) as conn:
            cur = conn.execute("DELETE FROM service_logs WHERE id = ?", (service_id,))
            if cur.rowcount == 0:
                raise HTTPException(status_code=404, detail="Catatan servis tidak ditemukan.")
            conn.commit()
        return {"ok": True}

    @application.put("/api/profile")
    def update_profile(payload: UpdateProfileRequest) -> dict[str, Any]:
        odo = parse_number_input(payload.odometer_km)
        if odo is None or odo < 0 or odo > 999999:
            raise HTTPException(status_code=422, detail="Odometer harus antara 0 sampai 999.999 km.")

        with get_connection(resolved_db) as conn:
            profile = conn.execute("SELECT active_vehicle_id FROM profiles WHERE id = 1").fetchone()
            if not profile:
                raise HTTPException(status_code=404, detail="Profil tidak ditemukan.")
            conn.execute(
                "UPDATE profiles SET full_name = ?, email = ? WHERE id = 1",
                (payload.full_name.strip(), payload.email.strip()),
            )
            conn.execute(
                "UPDATE vehicles SET name = ?, plate_number = ?, odometer_km = ? WHERE id = ?",
                (
                    payload.vehicle_name.strip(),
                    payload.plate_number.strip().upper(),
                    round(odo),
                    profile["active_vehicle_id"],
                ),
            )
            conn.commit()
        return {"ok": True}

    @application.post("/api/profile/toggle-reminders")
    def toggle_reminders() -> dict[str, Any]:
        with get_connection(resolved_db) as conn:
            row = conn.execute(
                "SELECT service_reminders_enabled FROM profiles WHERE id = 1"
            ).fetchone()
            next_val = 0 if (row and row["service_reminders_enabled"]) else 1
            conn.execute("UPDATE profiles SET service_reminders_enabled = ? WHERE id = 1", (next_val,))
            conn.commit()
        return {"ok": True, "service_reminders_enabled": bool(next_val)}

    @application.get("/api/costs/export.csv")
    def export_costs_csv() -> Response:
        state = _hydrate_state(resolved_db)
        csv_content = build_cost_report_csv(
            state["fuelLogs"],
            state["serviceLogs"],
            state["activeVehicle"],
            state["profile"],
        )
        return Response(
            content=csv_content,
            media_type="text/csv; charset=utf-8",
            headers={
                "Content-Disposition": 'attachment; filename="mototrack-laporan-biaya.csv"'
            },
        )

    @application.post("/api/reset-demo")
    def reset_demo() -> dict[str, Any]:
        reset_database(resolved_db)
        return {"ok": True}

    @application.exception_handler(ValueError)
    async def value_error_handler(_: Request, exc: ValueError) -> JSONResponse:
        return JSONResponse(status_code=422, content={"detail": str(exc)})

    return application


app = create_app()
