from datetime import datetime, timedelta, timezone
import jwt
from django.conf import settings
from django.contrib.auth.models import User
from ninja.errors import HttpError
from ninja.security import HttpBearer

from .models import RoleChoices, UserProfile

JWT_ALGORITHM = "HS256"
ACCESS_TOKEN_MINUTES = 60        # 1 hora
REFRESH_TOKEN_DAYS = 7           # 7 días


def get_user_role(user: User) -> str:
    if user.is_superuser:
        return RoleChoices.ADMIN
    profile, _ = UserProfile.objects.get_or_create(
        user=user,
        defaults={"role": RoleChoices.COCINA},
    )
    return profile.role


def create_access_token(user: User) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "user_id": user.id,
        "username": user.username,
        "role": get_user_role(user),
        "type": "access",
        "iat": now,
        "exp": now + timedelta(minutes=ACCESS_TOKEN_MINUTES),
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=JWT_ALGORITHM)


def create_refresh_token(user: User) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "user_id": user.id,
        "type": "refresh",
        "iat": now,
        "exp": now + timedelta(days=REFRESH_TOKEN_DAYS),
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=JWT_ALGORITHM)


def decode_token(token: str, expected_type: str = "access") -> dict | None:
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[JWT_ALGORITHM])
        if payload.get("type") != expected_type:
            return None
        return payload
    except (jwt.ExpiredSignatureError, jwt.InvalidTokenError):
        return None


class JWTAuth(HttpBearer):
    def authenticate(self, request, token: str):
        payload = decode_token(token, expected_type="access")
        if not payload:
            return None  # -> 401 Unauthorized

        user = (
            User.objects.select_related("profile")
            .filter(id=payload.get("user_id"), is_active=True)
            .first()
        )
        if not user:
            return None  # -> 401 Unauthorized

        request.user = user
        request.user_role = get_user_role(user)
        return user


class RoleAuth(JWTAuth):
    def __init__(self, allowed_roles: list[str]):
        super().__init__()
        self.allowed_roles = set(allowed_roles)

    def authenticate(self, request, token: str):
        user = super().authenticate(request, token)
        if user is None:
            return None  # -> 401 Unauthorized

        if request.user_role not in self.allowed_roles:
            raise HttpError(403, "No tienes permisos para realizar esta acción.")
        return user


# Guardias listos para usar en cualquier endpoint
auth_any = RoleAuth([RoleChoices.ADMIN, RoleChoices.ASISTENTE, RoleChoices.COCINA])
auth_staff = RoleAuth([RoleChoices.ADMIN, RoleChoices.ASISTENTE])
auth_admin = RoleAuth([RoleChoices.ADMIN])


# Helpers para lógica fina dentro de endpoints (ej. ocultar costos o bloquear precios)
def is_admin(request) -> bool:
    return getattr(request, "user_role", None) == RoleChoices.ADMIN


def is_asistente(request) -> bool:
    return getattr(request, "user_role", None) == RoleChoices.ASISTENTE


def is_cocina(request) -> bool:
    return getattr(request, "user_role", None) == RoleChoices.COCINA