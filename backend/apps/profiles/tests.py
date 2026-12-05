from datetime import date

from django.contrib.auth import get_user_model
from rest_framework import status
from rest_framework.test import APITestCase

from .models import Profile


class MyProfileApiTests(APITestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(
            username="profile-owner",
            email="profile-owner@example.com",
            password="CorrectHorseBatteryStaple42!",
            date_of_birth=date(2000, 1, 1),
        )
        self.client.force_authenticate(self.user)

    def test_profile_can_be_retrieved(self):
        Profile.objects.create(
            user=self.user, display_name="Avery", gender="woman", city="Pune"
        )

        response = self.client.get("/api/v1/profile/me/")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["display_name"], "Avery")

    def test_missing_profile_returns_not_found(self):
        response = self.client.get("/api/v1/profile/me/")

        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_duplicate_profile_creation_is_rejected(self):
        Profile.objects.create(
            user=self.user, display_name="Avery", gender="woman", city="Pune"
        )

        response = self.client.post(
            "/api/v1/profile/me/",
            {"display_name": "Avery 2", "gender": "woman", "city": "Mumbai"},
            format="multipart",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(Profile.objects.filter(user=self.user).count(), 1)

    def test_invalid_profile_input_is_rejected(self):
        response = self.client.post(
            "/api/v1/profile/me/",
            {"display_name": "", "gender": "invalid", "city": ""},
            format="multipart",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(Profile.objects.filter(user=self.user).exists())

    def test_profile_supports_partial_updates(self):
        Profile.objects.create(
            user=self.user, display_name="Avery", gender="woman", city="Pune"
        )

        response = self.client.patch(
            "/api/v1/profile/me/", {"city": "Delhi"}, format="multipart"
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["city"], "Delhi")
        self.assertEqual(response.data["display_name"], "Avery")

    def test_profile_endpoints_require_authentication(self):
        self.client.force_authenticate(user=None)

        read = self.client.get("/api/v1/profile/me/")
        create = self.client.post(
            "/api/v1/profile/me/",
            {"display_name": "Avery", "gender": "woman", "city": "Pune"},
            format="multipart",
        )

        self.assertEqual(read.status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertEqual(create.status_code, status.HTTP_401_UNAUTHORIZED)
