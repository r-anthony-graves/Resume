from django import template

register = template.Library()


@register.filter
def splitlines(value):
    """Split a multi-line description into a list of non-empty lines for bullet rendering."""
    if not value:
        return []
    return [line.strip() for line in value.splitlines() if line.strip()]
