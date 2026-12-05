from datetime import date, timedelta

from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from apps.matches.models import Match

from .models import Message


class ChatMessageApiTests(APITestCase):
    password = "CorrectHorseBatteryStaple42!"

    def setUp(self):
        user_model = get_user_model()
        self.sender = user_model.objects.create_user(
            username="chat-sender",
            email="chat-sender@example.com",
            password=self.password,
            date_of_birth=date(2000, 1, 1),
        )
        self.participant = user_model.objects.create_user(
            username="chat-participant",
            email="chat-participant@example.com",
            password=self.password,
            date_of_birth=date(1999, 1, 1),
        )
        self.outsider = user_model.objects.create_user(
            username="chat-outsider",
            email="chat-outsider@example.com",
            password=self.password,
            date_of_birth=date(1998, 1, 1),
        )
        self.match = Match.objects.create(user_one=self.sender, user_two=self.participant)
        self.url = f"/api/v1/chat/{self.match.public_id}/messages/"
        self.client.force_authenticate(self.sender)

    def test_participant_retrieves_history_in_chronological_order(self):
        older = Message.objects.create(match=self.match, sender=self.sender, body="First")
        newer = Message.objects.create(match=self.match, sender=self.participant, body="Second")
        older_time = timezone.now() - timedelta(minutes=2)
        newer_time = timezone.now() - timedelta(minutes=1)
        Message.objects.filter(pk=older.pk).update(created_at=older_time)
        Message.objects.filter(pk=newer.pk).update(created_at=newer_time)

        response = self.client.get(self.url)

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual([item["body"] for item in response.data["results"]], ["First", "Second"])

    def test_empty_history_returns_an_empty_page(self):
        response = self.client.get(self.url)

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["count"], 0)
        self.assertEqual(response.data["results"], [])

    def test_history_pagination_keeps_chronological_order_across_pages(self):
        start = timezone.now() - timedelta(minutes=5)
        for index in range(25):
            message = Message.objects.create(
                match=self.match,
                sender=self.sender,
                body=f"Message {index}",
            )
            Message.objects.filter(pk=message.pk).update(
                created_at=start + timedelta(seconds=index)
            )

        first_page = self.client.get(self.url)
        second_page = self.client.get(f"{self.url}?page=2")

        self.assertEqual(first_page.data["count"], 25)
        self.assertEqual([item["body"] for item in first_page.data["results"]], [f"Message {index}" for index in range(20)])
        self.assertEqual([item["body"] for item in second_page.data["results"]], [f"Message {index}" for index in range(20, 25)])

    def test_participant_can_send_message_with_server_assigned_sender_and_match(self):
        response = self.client.post(self.url, {"body": "Hello"}, format="json")

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        message = Message.objects.get()
        self.assertEqual(message.match, self.match)
        self.assertEqual(message.sender, self.sender)
        self.assertEqual(response.data["sender_id"], self.sender.id)

    def test_nonparticipant_cannot_read_conversation(self):
        self.client.force_authenticate(self.outsider)

        response = self.client.get(self.url)

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_nonparticipant_cannot_send_message(self):
        self.client.force_authenticate(self.outsider)

        response = self.client.post(self.url, {"body": "Not allowed"}, format="json")

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertFalse(Message.objects.exists())

    def test_empty_whitespace_and_overlong_messages_are_rejected(self):
        for body in ("", " \t\n ", "x" * 2001):
            with self.subTest(body=repr(body)):
                response = self.client.post(self.url, {"body": body}, format="json")
                self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(Message.objects.exists())

    def test_unauthenticated_user_cannot_access_conversation(self):
        self.client.force_authenticate(user=None)

        response = self.client.get(self.url)

        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)
