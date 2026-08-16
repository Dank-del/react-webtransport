from django.http import HttpResponse
from django.urls import path


def health(_request):
    return HttpResponse("ok")


urlpatterns = [path("health/", health)]
