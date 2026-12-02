"""Moderation service app (TG-101). Skeleton: no behaviour yet."""

from fastapi import FastAPI

from app.classifiers import (
    ImageClassifierProvider,
    TextClassifierProvider,
    get_image_classifier,
    get_text_classifier,
)


def create_app(
    text_provider: TextClassifierProvider = get_text_classifier,
    image_provider: ImageClassifierProvider = get_image_classifier,
) -> FastAPI:
    return FastAPI(title="Perseida moderation")
