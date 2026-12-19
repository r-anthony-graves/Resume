from datetime import date

from django.contrib.auth.models import User
from django.test import TestCase
from django.urls import reverse

from .models import Certification, PersonalInfo, WorkExperience
from .templatetags.resume_extras import json_highlight


class ResumeStyleTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        user = User.objects.create(username='ray')
        info = PersonalInfo.objects.create(
            user=user, first_name='Ray', last_name='Graves', email='ray@example.com',
            phone='5625550100', address1='1 Main', city='Long Beach', state='CA',
            zip_code='90802', summary='Tester <b>who</b> reads specs.')
        WorkExperience.objects.create(
            personal_info=info, company='County', position='Analyst', city='Riverside',
            state='CA', start_date=date(1999, 1, 1), end_date=date(2003, 1, 1),
            description='Built things\nTested things')
        Certification.objects.create(personal_info=info, name='ISTQB prep',
                                     issuing_organization='Board', completion_date=date(2026, 5, 1))
        Certification.objects.create(personal_info=info, name='Back-End', issuing_organization='MS')

    def test_default_is_profile(self):
        response = self.client.get(reverse('resume:home'))
        self.assertTemplateUsed(response, 'styles/profile.html')

    def test_classic_still_available(self):
        response = self.client.get(reverse('resume:home'), {'style': 'classic'})
        self.assertTemplateUsed(response, 'resume.html')

    def test_each_style_renders(self):
        for key, template in [('board', 'styles/board.html'),
                              ('workspace', 'styles/workspace.html'),
                              ('profile', 'styles/profile.html')]:
            with self.subTest(style=key):
                response = self.client.get(reverse('resume:home'), {'style': key})
                self.assertEqual(response.status_code, 200)
                self.assertTemplateUsed(response, template)
                self.assertContains(response, 'ISTQB prep')
                self.assertNotContains(response, '<b>who</b>')

    def test_unknown_style_falls_back(self):
        response = self.client.get(reverse('resume:home'), {'style': 'nope'})
        self.assertTemplateUsed(response, 'styles/profile.html')

    def test_settings_saves_choice_in_session(self):
        self.assertEqual(self.client.get(reverse('resume:settings')).status_code, 200)
        response = self.client.post(reverse('resume:settings'), {'style': 'board'})
        self.assertRedirects(response, reverse('resume:home'))
        self.assertTemplateUsed(self.client.get(reverse('resume:home')), 'styles/board.html')

    def test_settings_rejects_unknown_style(self):
        self.client.post(reverse('resume:settings'), {'style': 'nope'})
        self.assertTemplateUsed(self.client.get(reverse('resume:home')), 'styles/profile.html')

    def test_json_highlight_escapes(self):
        out = json_highlight('{"a": "<script>", "n": 3}')
        self.assertNotIn('<script>', out)
        self.assertIn('<span class="k">&quot;a&quot;</span>:', out)
        self.assertIn('<span class="n">3</span>', out)
