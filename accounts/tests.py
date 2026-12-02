from datetime import datetime, timedelta, timezone

import jwt
from django.conf import settings
from django.contrib.auth.models import User
from django.test import TestCase
from ninja import NinjaAPI
from ninja.testing import TestClient

from accounts.api import auth_router, users_router
from accounts.auth import (
    JWT_ALGORITHM,
    create_access_token,
    create_refresh_token,
    decode_token,
    get_user_role,
)
from accounts.models import RoleChoices, UserProfile

test_api = NinjaAPI(urls_namespace="accounts_test_api")
test_api.add_router("/auth", auth_router)
test_api.add_router("/users", users_router)
client = TestClient(test_api)


def make_user(
    username: str,
    password: str = "Pass1234",
    role: str = RoleChoices.COCINA,
    is_superuser: bool = False,
    is_active: bool = True,
) -> User:
    if is_superuser:
        user = User.objects.create_superuser(
            username=username,
            password=password,
            email=f"{username}@test.com",
        )
    else:
        user = User.objects.create_user(
            username=username,
            password=password,
            email=f"{username}@test.com",
            is_active=is_active,
        )
    profile, _ = UserProfile.objects.get_or_create(user=user)
    profile.role = role
    profile.save()
    return user


def auth_headers(user: User) -> dict:
    return {"Authorization": f"Bearer {create_access_token(user)}"}


class UserProfileAndJWTTests(TestCase):
    def test_signal_creates_cocina_profile_for_normal_user(self):
        user = User.objects.create_user(username="nuevo_cocina", password="Pass1234")
        self.assertTrue(hasattr(user, "profile"))
        self.assertEqual(user.profile.role, RoleChoices.COCINA)
        self.assertEqual(str(user.profile), "nuevo_cocina (Trabajador Cocina)")

    def test_signal_creates_admin_profile_for_superuser(self):
        su = User.objects.create_superuser(
            username="superadmin",
            password="Pass1234",
            email="su@test.com",
        )
        self.assertEqual(su.profile.role, RoleChoices.ADMIN)

    def test_get_user_role_forces_admin_for_superuser(self):
        su = make_user("su_forced", role=RoleChoices.COCINA, is_superuser=True)
        self.assertEqual(get_user_role(su), RoleChoices.ADMIN)

    def test_decode_token_validates_type_signature_and_expiration(self):
        user = make_user("jwt_user", role=RoleChoices.ASISTENTE)
        access = create_access_token(user)
        refresh = create_refresh_token(user)

        decoded_access = decode_token(access, expected_type="access")
        self.assertIsNotNone(decoded_access)
        self.assertEqual(decoded_access["user_id"], user.id)
        self.assertEqual(decoded_access["role"], RoleChoices.ASISTENTE)

        # Rechaza tipos cruzados
        self.assertIsNone(decode_token(refresh, expected_type="access"))
        self.assertIsNone(decode_token(access, expected_type="refresh"))

        # Rechaza token expirado
        expired_payload = {
            "user_id": user.id,
            "type": "access",
            "exp": datetime.now(timezone.utc) - timedelta(minutes=5),
        }
        expired_token = jwt.encode(
            expired_payload, settings.SECRET_KEY, algorithm=JWT_ALGORITHM
        )
        self.assertIsNone(decode_token(expired_token, expected_type="access"))

        # Rechaza firma inválida
        bad_token = jwt.encode(
            {"user_id": user.id, "type": "access"},
            "clave-incorrecta",
            algorithm=JWT_ALGORITHM,
        )
        self.assertIsNone(decode_token(bad_token, expected_type="access"))


class AuthEndpointsTests(TestCase):
    def setUp(self):
        self.admin = make_user("admin_u", role=RoleChoices.ADMIN)
        self.asistente = make_user("asist_u", role=RoleChoices.ASISTENTE)
        self.cocina = make_user("cocina_u", role=RoleChoices.COCINA)
        self.inactivo = make_user("inactivo_u", role=RoleChoices.COCINA, is_active=False)

    def test_login_success_and_strips_username(self):
        res = client.post(
            "/auth/login",
            json={"username": "  admin_u  ", "password": "Pass1234"},
        )
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertIn("access", data)
        self.assertIn("refresh", data)
        self.assertEqual(data["user"]["username"], "admin_u")
        self.assertEqual(data["user"]["role"], RoleChoices.ADMIN)

    def test_login_wrong_password_returns_401(self):
        res = client.post(
            "/auth/login",
            json={"username": "admin_u", "password": "wrong"},
        )
        self.assertEqual(res.status_code, 401)

    def test_login_inactive_user_is_rejected(self):
        res = client.post(
            "/auth/login",
            json={"username": "inactivo_u", "password": "Pass1234"},
        )
        # Con ModelBackend por defecto devuelve 401; con AllowAllUsersModelBackend devuelve 403
        self.assertIn(res.status_code, (401, 403))

    def test_refresh_token_success(self):
        refresh = create_refresh_token(self.asistente)
        res = client.post("/auth/refresh", json={"refresh": refresh})
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertIn("access", data)
        self.assertEqual(data["user"]["username"], "asist_u")

    def test_refresh_rejects_access_token_and_inactive_user(self):
        access = create_access_token(self.asistente)
        res = client.post("/auth/refresh", json={"refresh": access})
        self.assertEqual(res.status_code, 401)

        inactive_refresh = create_refresh_token(self.inactivo)
        res_inactive = client.post("/auth/refresh", json={"refresh": inactive_refresh})
        self.assertEqual(res_inactive.status_code, 401)

    def test_me_allowed_for_all_roles(self):
        for user, expected_role in [
            (self.admin, RoleChoices.ADMIN),
            (self.asistente, RoleChoices.ASISTENTE),
            (self.cocina, RoleChoices.COCINA),
        ]:
            res = client.get("/auth/me", headers=auth_headers(user))
            self.assertEqual(res.status_code, 200)
            self.assertEqual(res.json()["role"], expected_role)

    def test_me_rejects_unauthenticated_refresh_and_inactive_tokens(self):
        self.assertEqual(client.get("/auth/me").status_code, 401)

        refresh = create_refresh_token(self.admin)
        res_refresh = client.get(
            "/auth/me", headers={"Authorization": f"Bearer {refresh}"}
        )
        self.assertEqual(res_refresh.status_code, 401)

        res_inactive = client.get("/auth/me", headers=auth_headers(self.inactivo))
        self.assertEqual(res_inactive.status_code, 401)

    def test_change_password_success_and_validations(self):
        # Contraseña actual incorrecta
        res_bad = client.post(
            "/auth/change-password",
            json={"current_password": "otra", "new_password": "NewPass123"},
            headers=auth_headers(self.cocina),
        )
        self.assertEqual(res_bad.status_code, 400)

        # Nueva contraseña menor a 6 caracteres
        res_short = client.post(
            "/auth/change-password",
            json={"current_password": "Pass1234", "new_password": "123"},
            headers=auth_headers(self.cocina),
        )
        self.assertEqual(res_short.status_code, 400)

        # Cambio exitoso
        res_ok = client.post(
            "/auth/change-password",
            json={"current_password": "Pass1234", "new_password": "NewPass123"},
            headers=auth_headers(self.cocina),
        )
        self.assertEqual(res_ok.status_code, 200)

        # Verifica login con nueva contraseña y rechazo de la anterior
        self.assertEqual(
            client.post(
                "/auth/login",
                json={"username": "cocina_u", "password": "Pass1234"},
            ).status_code,
            401,
        )
        self.assertEqual(
            client.post(
                "/auth/login",
                json={"username": "cocina_u", "password": "NewPass123"},
            ).status_code,
            200,
        )


class UsersManagementEndpointsTests(TestCase):
    def setUp(self):
        self.admin = make_user("admin_m", role=RoleChoices.ADMIN)
        self.asistente = make_user("asist_m", role=RoleChoices.ASISTENTE)
        self.cocina = make_user("cocina_m", role=RoleChoices.COCINA)

    def test_list_users_permissions(self):
        self.assertEqual(client.get("/users/").status_code, 401)
        self.assertEqual(
            client.get("/users/", headers=auth_headers(self.asistente)).status_code, 403
        )
        self.assertEqual(
            client.get("/users/", headers=auth_headers(self.cocina)).status_code, 403
        )

        res = client.get("/users/", headers=auth_headers(self.admin))
        self.assertEqual(res.status_code, 200)
        usernames = [u["username"] for u in res.json()]
        self.assertEqual(usernames, ["admin_m", "asist_m", "cocina_m"])

    def test_create_user_success_and_validations(self):
        # Prohibido para no-admin
        res_forbidden = client.post(
            "/users/",
            json={"username": "otro", "password": "Pass1234", "role": RoleChoices.COCINA},
            headers=auth_headers(self.asistente),
        )
        self.assertEqual(res_forbidden.status_code, 403)

        # Validaciones 400
        invalid_payloads = [
            {"username": "   ", "password": "Pass1234", "role": RoleChoices.COCINA},
            {"username": "corto", "password": "123", "role": RoleChoices.COCINA},
            {"username": "COCINA_M", "password": "Pass1234", "role": RoleChoices.COCINA},
            {"username": "malrol", "password": "Pass1234", "role": "GERENTE"},
        ]
        for payload in invalid_payloads:
            res = client.post("/users/", json=payload, headers=auth_headers(self.admin))
            self.assertEqual(res.status_code, 400, f"Falló con payload: {payload}")

        # Creación exitosa
        res_ok = client.post(
            "/users/",
            json={
                "username": "nuevo_asist",
                "password": "Pass1234",
                "first_name": "Ana",
                "last_name": "Pérez",
                "email": "ana@test.com",
                "role": RoleChoices.ASISTENTE,
            },
            headers=auth_headers(self.admin),
        )
        self.assertEqual(res_ok.status_code, 200)
        data = res_ok.json()
        self.assertEqual(data["username"], "nuevo_asist")
        self.assertEqual(data["role"], RoleChoices.ASISTENTE)
        self.assertTrue(data["is_active"])

    def test_update_user_and_self_lockout_protection(self):
        # Admin no puede desactivarse ni quitarse el rol ADMIN
        res_self_inactive = client.put(
            f"/users/{self.admin.id}",
            json={"is_active": False},
            headers=auth_headers(self.admin),
        )
        self.assertEqual(res_self_inactive.status_code, 400)

        res_self_demote = client.put(
            f"/users/{self.admin.id}",
            json={"role": RoleChoices.COCINA},
            headers=auth_headers(self.admin),
        )
        self.assertEqual(res_self_demote.status_code, 400)

        # Rol inválido -> 400
        res_bad_role = client.put(
            f"/users/{self.cocina.id}",
            json={"role": "INVALIDO"},
            headers=auth_headers(self.admin),
        )
        self.assertEqual(res_bad_role.status_code, 400)

        # Usuario inexistente -> 404
        res_404 = client.put(
            "/users/999999",
            json={"first_name": "X"},
            headers=auth_headers(self.admin),
        )
        self.assertEqual(res_404.status_code, 404)

        # Actualización exitosa
        res_ok = client.put(
            f"/users/{self.cocina.id}",
            json={
                "first_name": "Carlos",
                "role": RoleChoices.ASISTENTE,
                "is_active": False,
            },
            headers=auth_headers(self.admin),
        )
        self.assertEqual(res_ok.status_code, 200)
        data = res_ok.json()
        self.assertEqual(data["first_name"], "Carlos")
        self.assertEqual(data["role"], RoleChoices.ASISTENTE)
        self.assertFalse(data["is_active"])

    def test_reset_password_endpoint(self):
        # No-admin -> 403
        res_403 = client.post(
            f"/users/{self.cocina.id}/reset-password",
            json={"new_password": "Reset1234"},
            headers=auth_headers(self.asistente),
        )
        self.assertEqual(res_403.status_code, 403)

        # Corta -> 400
        res_400 = client.post(
            f"/users/{self.cocina.id}/reset-password",
            json={"new_password": "123"},
            headers=auth_headers(self.admin),
        )
        self.assertEqual(res_400.status_code, 400)

        # Exitosa -> 200 y login válido
        res_ok = client.post(
            f"/users/{self.cocina.id}/reset-password",
            json={"new_password": "Reset1234"},
            headers=auth_headers(self.admin),
        )
        self.assertEqual(res_ok.status_code, 200)
        self.assertEqual(
            client.post(
                "/auth/login",
                json={"username": "cocina_m", "password": "Reset1234"},
            ).status_code,
            200,
        )

    def test_delete_user_and_self_delete_protection(self):
        # No puede eliminarse a sí mismo
        res_self = client.delete(
            f"/users/{self.admin.id}", headers=auth_headers(self.admin)
        )
        self.assertEqual(res_self.status_code, 400)

        # No-admin -> 403
        res_403 = client.delete(
            f"/users/{self.cocina.id}", headers=auth_headers(self.asistente)
        )
        self.assertEqual(res_403.status_code, 403)

        # Eliminación exitosa
        res_ok = client.delete(
            f"/users/{self.cocina.id}", headers=auth_headers(self.admin)
        )
        self.assertEqual(res_ok.status_code, 200)
        self.assertFalse(User.objects.filter(id=self.cocina.id).exists())