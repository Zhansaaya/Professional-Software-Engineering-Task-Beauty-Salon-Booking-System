from fastapi import APIRouter

from app.api.v1 import admin_appointments, admin_catalog, admin_salon, auth, bookings, health, public, specialist

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(health.router)
api_router.include_router(auth.router)
api_router.include_router(public.router)
api_router.include_router(bookings.router)
api_router.include_router(specialist.router)
api_router.include_router(admin_appointments.router)
api_router.include_router(admin_catalog.router)
api_router.include_router(admin_salon.router)
