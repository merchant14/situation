from datetime import date

from django.contrib.auth import get_user_model
from rest_framework import status
from rest_framework.test import APITestCase

from .models import Preference


class MyPreferencesApiTests(APITestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(
            username="preferences-owner",
            email="preferences-owner@example.com",
            password="CorrectHorseBatteryStaple42!",
            date_of_birth=date(2000, 1, 1),
        )
        self.client.force_authenticate(self.user)

    def create_preferences(self):
        return Preference.objects.create(
            user=self.user,
            connection_goal="situationship",
            connection_style="emotional",
            exclusivity="no",
            meeting_frequency="flexible",
        )

    def test_preferences_can_be_retrieved(self):
        self.create_preferences()

        response = self.client.get("/api/v1/preferences/me/")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["connection_goal"], "situationship")

    def test_missing_preferences_returns_not_found(self):
        response = self.client.get("/api/v1/preferences/me/")

        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_duplicate_preferences_creation_is_rejected(self):
        self.create_preferences()

        response = self.client.post(
            "/api/v1/preferences/me/",
            {
                "connection_goal": "casual_dating",
                "connection_style": "romantic",
                "exclusivity": "yes",
                "meeting_frequency": "weekly",
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(Preference.objects.filter(user=self.user).count(), 1)

    def test_invalid_preferences_are_rejected(self):
        response = self.client.post(
            "/api/v1/preferences/me/",
            {
                "connection_goal": "invalid",
                "connection_style": "emotional",
                "exclusivity": "no",
                "meeting_frequency": "flexible",
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(Preference.objects.filter(user=self.user).exists())

    def test_preferences_support_partial_updates(self):
        self.create_preferences()

        response = self.client.patch(
            "/api/v1/preferences/me/",
            {"connection_goal": "casual_dating"},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["connection_goal"], "casual_dating")
        self.assertEqual(response.data["connection_style"], "emotional")

    def test_preferences_endpoints_require_authentication(self):
        self.client.force_authenticate(user=None)

        read = self.client.get("/api/v1/preferences/me/")
        create = self.client.post(
            "/api/v1/preferences/me/",
            {
                "connection_goal": "situationship",
                "connection_style": "emotional",
                "exclusivity": "no",
                "meeting_frequency": "flexible",
            },
            format="json",
        )

        self.assertEqual(read.status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertEqual(create.status_code, status.HTTP_401_UNAUTHORIZED)
