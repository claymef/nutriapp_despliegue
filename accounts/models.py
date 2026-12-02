from django.contrib.auth.models import User
from django.db import models
from django.db.models.signals import post_save
from django.dispatch import receiver


class RoleChoices(models.TextChoices):
    ADMIN = "ADMIN", "Administrador"
    ASISTENTE = "ASISTENTE", "Trabajador Asistente"
    COCINA = "COCINA", "Trabajador Cocina"


class UserProfile(models.Model):
    user = models.OneToOneField(
        User,
        on_delete=models.CASCADE,
        related_name="profile",
    )
    role = models.CharField(
        max_length=20,
        choices=RoleChoices.choices,
        default=RoleChoices.COCINA,
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Perfil de Usuario"
        verbose_name_plural = "Perfiles de Usuario"

    def __str__(self):
        return f"{self.user.username} ({self.get_role_display()})"


@receiver(post_save, sender=User)
def create_or_ensure_user_profile(sender, instance, created, **kwargs):
    if created:
        default_role = RoleChoices.ADMIN if instance.is_superuser else RoleChoices.COCINA
        UserProfile.objects.get_or_create(user=instance, defaults={"role": default_role})