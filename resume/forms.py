from django import forms
from .models import State

class ContactForm(forms.Form):
    first_name = forms.CharField(required=False)
    last_name = forms.CharField(required=False)
    email = forms.EmailField(required=False)
    phone = forms.CharField(required=False)
    company = forms.CharField(required=False)
    title = forms.CharField(required=False)
    city = forms.CharField(required=False)
    state = forms.ModelChoiceField(
        queryset=State.objects.all().order_by('name'),
        empty_label="Select State",
        required=False
    )

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        # Add any custom field attributes, placeholders, or widget customization here
        self.fields['email'].widget.attrs.update({'class': 'form-control'})
        self.fields['phone'].widget.attrs.update({'class': 'form-control'})
        self.fields['first_name'].widget.attrs.update({'class': 'form-control'})
        self.fields['last_name'].widget.attrs.update({'class': 'form-control'})
        self.fields['company'].widget.attrs.update({'class': 'form-control'})
        self.fields['title'].widget.attrs.update({'class': 'form-control'})
        self.fields['city'].widget.attrs.update({'class': 'form-control'})
        self.fields['state'].widget.attrs.update({'class': 'form-control'})

    def clean_phone(self):
        phone = self.cleaned_data.get('phone')
        if phone:
            # Remove any non-digit characters from phone number
            phone = ''.join(filter(str.isdigit, phone))
            # Basic validation for US phone numbers
            if len(phone) != 10:
                raise forms.ValidationError("Please enter a valid 10-digit phone number.")
        return phone