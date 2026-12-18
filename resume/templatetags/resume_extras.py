import re

from django import template
from django.utils.html import escape
from django.utils.safestring import mark_safe

register = template.Library()


@register.filter
def splitlines(value):
    """Split a multi-line description into a list of non-empty lines for bullet rendering."""
    if not value:
        return []
    return [line.strip() for line in value.splitlines() if line.strip()]


_JSON_TOKEN = re.compile(r'(&quot;(?:[^&]|&(?!quot;))*?&quot;)(\s*:)?|\b(-?\d+(?:\.\d+)?|true|false|null)\b')


@register.filter
def json_highlight(value):
    """Escape a JSON string and wrap keys, strings and numbers in spans for colouring."""
    def wrap(m):
        if m.group(1):
            cls = 'k' if m.group(2) else 's'
            return f'<span class="{cls}">{m.group(1)}</span>{m.group(2) or ""}'
        return f'<span class="n">{m.group(3)}</span>'
    return mark_safe(_JSON_TOKEN.sub(wrap, escape(value)))


@register.filter
def get_item(mapping, key):
    """Look up a dict value by a variable key in templates."""
    return mapping.get(key) if hasattr(mapping, 'get') else None


@register.filter
def years(obj):
    """'1999–2003', or one year when start and end match; 'now' for an open end."""
    start = obj.start_date.year if getattr(obj, 'start_date', None) else None
    end = obj.end_date.year if getattr(obj, 'end_date', None) else None
    if start is None:
        return end or ''
    if end is None:
        return f'{start}–now'
    return str(start) if start == end else f'{start}–{end}'
