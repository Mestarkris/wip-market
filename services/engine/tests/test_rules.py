from datetime import datetime, timedelta

from app.rules import allowed_templates, clamp_probability, ethics_flags, guess_stage, short_name, validate_draft

NOW = datetime(2026, 12, 4, 12, 0)


def test_ethics_blocks_harm_topics():
    assert ethics_flags("Three killed in factory explosion")
    assert ethics_flags("Star striker injured before final")
    assert not ethics_flags("SEC approves spot SOL ETF")


def test_stage_guess():
    assert guess_stage("Apple reportedly in talks to buy Perplexity") == "RUMOUR"
    assert guess_stage("Apple confirms acquisition of Perplexity") == "CONFIRMED"


def test_single_source_only_confirmation():
    assert allowed_templates(1) == {"CONFIRMATION"}
    assert "BINARY_DEADLINE" in allowed_templates(2)


def test_validate_draft():
    ok = validate_draft("CONFIRMATION", "Will X confirm Y by 10 Dec?", NOW + timedelta(days=3), NOW, 1)
    assert ok == []
    bad = validate_draft("BINARY_DEADLINE", "Will X happen", NOW + timedelta(minutes=2), NOW, 1)
    assert len(bad) == 3


def test_short_name_fits_64_bytes():
    name = short_name("Will an official source confirm that the very long rumour about everything is true?")
    assert len(name.encode()) <= 64


def test_clamp():
    assert clamp_probability(0.0) == 0.05 and clamp_probability(1.2) == 0.95
