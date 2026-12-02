from typing import List, Optional
from django.contrib.auth import authenticate
from django.contrib.auth.models import User
from django.shortcuts import get_object_or_404
from ninja import Router, Schema
from ninja.errors import HttpError

from .auth import (
    auth_admin,
    auth_any,
    create_access_token,
    create_refresh_token,
    decode_token,
    get_user_role,
)
from .models import RoleChoices, UserProfile

auth_router = Router(tags=["Autenticación"])
users_router = Router(tags=["Usuarios"])


# ================= SCHEMAS =================

class UserOut(Schema):
    id: int
    username: str
    first_name: str
    last_name: str
    email: str
    role: str
    is_active: bool


class LoginIn(Schema):
    username: str
    password: str


class TokenOut(Schema):
    access: str
    refresh: str
    user: UserOut


class RefreshIn(Schema):
    refresh: str


class RefreshOut(Schema):
    access: str
    user: UserOut


class ChangePasswordIn(Schema):
    current_password: str
    new_password: str


class UserCreateIn(Schema):
    username: str
    password: str
    first_name: str = ""
    last_name: str = ""
    email: str = ""
    role: str = RoleChoices.COCINA


class UserUpdateIn(Schema):
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    email: Optional[str] = None
    role: Optional[str] = None
    is_active: Optional[bool] = None


class ResetPasswordIn(Schema):
    new_password: str


def _serialize_user(user: User) -> dict:
    return {
        "id": user.id,
        "username": user.username,
        "first_name": user.first_name or "",
        "last_name": user.last_name or "",
        "email": user.email or "",
        "role": get_user_role(user),
        "is_active": user.is_active,
    }


def _validate_role(role: str):
    if role not in RoleChoices.values:
        raise HttpError(400, f"Rol inválido. Opciones permitidas: {', '.join(RoleChoices.values)}")


# ================= AUTH ENDPOINTS =================

@auth_router.post("/login", response=TokenOut, auth=None)
def login(request, payload: LoginIn):
    user = authenticate(username=payload.username.strip(), password=payload.password)
    if not user:
        raise HttpError(401, "Usuario o contraseña incorrectos.")
    if not user.is_active:
        raise HttpError(403, "Esta cuenta está desactivada. Contacta al administrador.")

    return {
        "access": create_access_token(user),
        "refresh": create_refresh_token(user),
        "user": _serialize_user(user),
    }


@auth_router.post("/refresh", response=RefreshOut, auth=None)
def refresh_token(request, payload: RefreshIn):
    data = decode_token(payload.refresh, expected_type="refresh")
    if not data:
        raise HttpError(401, "Sesión expirada. Inicia sesión nuevamente.")

    user = User.objects.filter(id=data.get("user_id"), is_active=True).first()
    if not user:
        raise HttpError(401, "Usuario no válido o desactivado.")

    return {
        "access": create_access_token(user),
        "user": _serialize_user(user),
    }


@auth_router.get("/me", response=UserOut, auth=auth_any)
def me(request):
    return _serialize_user(request.auth)


@auth_router.post("/change-password", auth=auth_any)
def change_password(request, payload: ChangePasswordIn):
    user = request.auth
    if not user.check_password(payload.current_password):
        raise HttpError(400, "La contraseña actual es incorrecta.")
    if len(payload.new_password) < 6:
        raise HttpError(400, "La nueva contraseña debe tener al menos 6 caracteres.")

    user.set_password(payload.new_password)
    user.save()
    return {"message": "Contraseña actualizada correctamente."}


# ================= USERS MANAGEMENT (SOLO ADMIN) =================

@users_router.get("/", response=List[UserOut], auth=auth_admin)
def list_users(request):
    users = User.objects.select_related("profile").order_by("id")
    return [_serialize_user(u) for u in users]


@users_router.post("/", response=UserOut, auth=auth_admin)
def create_user(request, payload: UserCreateIn):
    username = payload.username.strip()
    if not username:
        raise HttpError(400, "El nombre de usuario es obligatorio.")
    if len(payload.password) < 6:
        raise HttpError(400, "La contraseña debe tener al menos 6 caracteres.")
    if User.objects.filter(username__iexact=username).exists():
        raise HttpError(400, f"El usuario '{username}' ya existe.")

    _validate_role(payload.role)

    user = User.objects.create_user(
        username=username,
        password=payload.password,
        first_name=payload.first_name.strip(),
        last_name=payload.last_name.strip(),
        email=payload.email.strip(),
        is_active=True,
    )
    profile, _ = UserProfile.objects.get_or_create(user=user)
    profile.role = payload.role
    profile.save()

    return _serialize_user(user)


@users_router.put("/{user_id}", response=UserOut, auth=auth_admin)
def update_user(request, user_id: int, payload: UserUpdateIn):
    user = get_object_or_404(User, id=user_id)

    # Evitar que el admin se bloquee a sí mismo
    if user.id == request.auth.id:
        if payload.is_active is False:
            raise HttpError(400, "No puedes desactivar tu propia cuenta.")
        if payload.role is not None and payload.role != RoleChoices.ADMIN:
            raise HttpError(400, "No puedes quitarte el rol de Administrador a ti mismo.")

    if payload.first_name is not None:
        user.first_name = payload.first_name.strip()
    if payload.last_name is not None:
        user.last_name = payload.last_name.strip()
    if payload.email is not None:
        user.email = payload.email.strip()
    if payload.is_active is not None:
        user.is_active = payload.is_active
    user.save()

    if payload.role is not None:
        _validate_role(payload.role)
        profile, _ = UserProfile.objects.get_or_create(user=user)
        profile.role = payload.role
        profile.save()

    return _serialize_user(user)


@users_router.post("/{user_id}/reset-password", auth=auth_admin)
def reset_user_password(request, user_id: int, payload: ResetPasswordIn):
    if len(payload.new_password) < 6:
        raise HttpError(400, "La contraseña debe tener al menos 6 caracteres.")
    user = get_object_or_404(User, id=user_id)
    user.set_password(payload.new_password)
    user.save()
    return {"message": f"Contraseña de '{user.username}' restablecida."}


@users_router.delete("/{user_id}", auth=auth_admin)
def delete_user(request, user_id: int):
    user = get_object_or_404(User, id=user_id)
    if user.id == request.auth.id:
        raise HttpError(400, "No puedes eliminar tu propia cuenta.")
    user.delete()
    return {"message": "Usuario eliminado."}