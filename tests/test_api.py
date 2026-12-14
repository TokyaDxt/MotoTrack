from pathlib import Path

from fastapi.testclient import TestClient

from app.main import create_app


def make_client(tmp_path: Path) -> TestClient:
    db_file = tmp_path / "test_mototrack.db"
    application = create_app(db_path=db_file)
    return TestClient(application)


def test_health_and_html_root(tmp_path: Path):
    with make_client(tmp_path) as client:
        r_health = client.get("/health")
        assert r_health.status_code == 200
        assert r_health.json()["status"] == "ok"

        r_html = client.get("/")
        assert r_html.status_code == 200
        assert "MotoTrack" in r_html.text
        assert "leaflet" in r_html.text.lower()


def test_multi_vehicle_lifecycle_and_constraints(tmp_path: Path):
    with make_client(tmp_path) as client:
        s0 = client.get("/api/state").json()
        assert len(s0["vehicles"]) == 2
        assert s0["activeVehicle"]["name"] == "Honda Vario 160"

        # Switch to second seeded vehicle
        second_id = s0["vehicles"][1]["id"]
        assert client.patch(f"/api/vehicles/{second_id}/select").status_code == 200
        s1 = client.get("/api/state").json()
        assert s1["activeVehicle"]["id"] == second_id

        # Add a 3rd vehicle (auto-activates)
        res_add = client.post(
            "/api/vehicles",
            json={"name": "Honda PCX 160", "plate_number": "b 9999 pcx", "odometer_km": "1.200"},
        )
        assert res_add.status_code == 201
        pcx_id = res_add.json()["vehicle_id"]
        s2 = client.get("/api/state").json()
        assert s2["activeVehicle"]["name"] == "Honda PCX 160"
        assert s2["activeVehicle"]["plate_number"] == "B 9999 PCX"
        assert s2["activeVehicle"]["odometer_km"] == 1200
        assert len(s2["maintenance"]) == 3

        # Delete two vehicles, then verify deleting the last remaining vehicle is blocked
        assert client.delete(f"/api/vehicles/{pcx_id}").status_code == 200
        assert client.delete(f"/api/vehicles/{second_id}").status_code == 200
        last_id = client.get("/api/state").json()["vehicles"][0]["id"]
        r_last = client.delete(f"/api/vehicles/{last_id}")
        assert r_last.status_code == 400


def test_ride_gps_fuel_service_and_csv_workflows(tmp_path: Path):
    with make_client(tmp_path) as client:
        initial_odo = client.get("/api/state").json()["activeVehicle"]["odometer_km"]

        # 1. Manual Motor ride increments odometer
        r_ride = client.post(
            "/api/rides",
            json={
                "mode": "Motor",
                "name": "Test Rute Pagi",
                "distance_km": "10,0",
                "duration_minutes": "22",
                "max_speed_kmh": "50",
            },
        )
        assert r_ride.status_code == 201
        assert client.get("/api/state").json()["activeVehicle"]["odometer_km"] == initial_odo + 10

        # 2. Walking ride does NOT increment vehicle odometer
        r_walk = client.post(
            "/api/rides",
            json={
                "mode": "Jalan kaki",
                "name": "Jalan Sore",
                "distance_km": "3,0",
                "duration_minutes": "35",
                "max_speed_kmh": "6",
            },
        )
        assert r_walk.status_code == 201
        assert client.get("/api/state").json()["activeVehicle"]["odometer_km"] == initial_odo + 10

        # 3. Live GPS active trip workflow
        assert (
            client.post(
                "/api/active-trip/start",
                json={"mode": "Motor", "route_name": "GPS Live Route"},
            ).status_code
            == 200
        )
        assert (
            client.post("/api/active-trip/point", json={"lat": -6.2000, "lng": 106.8200}).status_code
            == 200
        )
        pt2 = client.post("/api/active-trip/point", json={"lat": -6.2200, "lng": 106.8300})
        assert pt2.status_code == 200
        assert pt2.json()["distance_km"] > 2.0

        r_fin = client.post("/api/active-trip/finish", json={})
        assert r_fin.status_code == 200
        latest = client.get("/api/state").json()["rides"][0]
        assert latest["name"] == "GPS Live Route"
        assert len(latest["route_points"]) == 2

        # 4. Fuel & Service logs + maintenance reset
        assert (
            client.post(
                "/api/fuel",
                json={"odometer_km": "13.000", "liters": "4,5", "total_cost_idr": "60.000"},
            ).status_code
            == 201
        )
        s_after_fuel = client.get("/api/state").json()
        assert s_after_fuel["activeVehicle"]["odometer_km"] == 13000

        oil_id = s_after_fuel["maintenance"][0]["id"]
        assert (
            client.post(
                "/api/service",
                json={"component_id": oil_id, "odometer_km": "13.000", "total_cost_idr": "95.000"},
            ).status_code
            == 201
        )
        s_after_svc = client.get("/api/state").json()
        assert s_after_svc["maintenance"][0]["progressPercent"] == 0
        assert s_after_svc["maintenance"][0]["stateLabel"] == "Aman"

        # 5. CSV Export & Reset demo
        csv_resp = client.get("/api/costs/export.csv")
        assert csv_resp.status_code == 200
        assert "text/csv" in csv_resp.headers["content-type"]
        assert "Honda Vario 160" in csv_resp.text

        assert client.post("/api/reset-demo").status_code == 200
        assert client.get("/api/state").json()["activeVehicle"]["odometer_km"] == 12448


def test_validation_errors(tmp_path: Path):
    with make_client(tmp_path) as client:
        bad_ride = client.post(
            "/api/rides",
            json={"mode": "Motor", "name": "Rute", "distance_km": "-5", "duration_minutes": "10", "max_speed_kmh": "40"},
        )
        assert bad_ride.status_code == 422

        bad_pt = client.post("/api/active-trip/point", json={"lat": 200.0, "lng": 106.8})
        assert bad_pt.status_code == 422

        bad_profile = client.put(
            "/api/profile",
            json={"full_name": "Adit", "email": "not-an-email", "vehicle_name": "Vario", "plate_number": "B 123", "odometer_km": "100"},
        )
        assert bad_profile.status_code == 422
