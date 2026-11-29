import copy
import json
from pathlib import Path

import pytest

from app.workflow import render, scan

FIX = Path(__file__).parent / "fixtures"
TXT2IMG = json.loads((FIX / "minimal_txt2img.json").read_text())
UI_FORMAT = {"nodes": [{"id": 1, "type": "KSampler"}], "links": []}


def hires():
    w = copy.deepcopy(TXT2IMG)
    w["20"] = {
        "class_type": "KSampler",
        "inputs": {"seed": 11, "steps": 20, "cfg": 7.0, "sampler_name": "euler",
                   "scheduler": "normal", "denoise": 0.4, "model": ["4", 0],
                   "positive": ["21", 0], "negative": ["22", 0], "latent_image": ["3", 0]},
    }
    w["21"] = {"class_type": "CLIPTextEncode", "inputs": {"text": "HiresPos", "clip": ["4", 1]}}
    w["22"] = {"class_type": "CLIPTextEncode", "inputs": {"text": "HiresNeg", "clip": ["4", 1]}}
    return w


def img2img():
    w = copy.deepcopy(TXT2IMG)
    del w["5"]
    w["10"] = {"class_type": "LoadImage", "inputs": {"image": "cat.png"}}
    w["11"] = {"class_type": "VAEEncode", "inputs": {"pixels": ["10", 0], "vae": ["4", 2]}}
    w["3"]["inputs"]["latent_image"] = ["11", 0]
    w["3"]["inputs"]["denoise"] = 0.65
    return w


def inpaint():
    w = img2img()
    w["12"] = {"class_type": "LoadImageMask", "inputs": {"image": "mask.png"}}
    return w


def orphans():
    return {
        "6": {"class_type": "CLIPTextEncode", "inputs": {"text": "orphan"}},
        "7": {"class_type": "CLIPTextEncode", "inputs": {"text": "orphan2"}},
        "8": {"class_type": "VAEDecode", "inputs": {}},
        "9": {"class_type": "SaveImage", "inputs": {"images": ["8", 0]}},
    }


def test_scan_txt2img_defaults():
    r = scan(TXT2IMG)
    assert r.slot_map.positive == ["6"]
    assert r.slot_map.negative == ["7"]
    assert r.slot_map.image is None
    assert set(r.candidates) == {"6", "7"}
    p = r.slot_map.params
    for name, ntype, default in (
        ("seed", "int", 834102593),
        ("steps", "int", 25),
        ("cfg", "float", 7.0),
        ("sampler_name", "str", "euler"),
        ("scheduler", "str", "normal"),
        ("denoise", "float", 1.0),
    ):
        pr = p[name]
        assert (pr.node, pr.input, pr.type, pr.default) == ("3", name, ntype, default)


def test_scan_hires_text_slots_are_lists():
    r = scan(hires())
    assert r.slot_map.positive == ["6", "21"]
    assert r.slot_map.negative == ["7", "22"]


def test_scan_img2img_image_slot():
    r = scan(img2img())
    assert r.slot_map.image == "10"


def test_scan_inpaint_flag():
    r = scan(inpaint())
    assert r.inpaint_shaped is True


def test_scan_orphans_no_sampler_defaults():
    r = scan(orphans())
    assert r.slot_map.positive == []
    assert r.slot_map.negative == []
    assert set(r.candidates) == {"6", "7"}


def test_scan_rejects_ui_format():
    with pytest.raises(ValueError, match="Save \\(API format\\)"):
        scan(UI_FORMAT)


def test_render_injects_all_text_nodes_without_input_mutation():
    w = hires()
    sm = scan(w).slot_map
    out = render(w, sm, positive="GOOD", negative="BAD", params={})
    assert out["6"]["inputs"]["text"] == "GOOD"
    assert out["21"]["inputs"]["text"] == "GOOD"
    assert out["7"]["inputs"]["text"] == "BAD"
    assert out["22"]["inputs"]["text"] == "BAD"
    assert TXT2IMG["6"]["inputs"]["text"] == "PositivePrompt"


def test_render_seed_randomize_resolves_to_fresh_int():
    sm = scan(TXT2IMG).slot_map
    out = render(TXT2IMG, sm, positive="a", negative="b", params={"seed": None})
    seed = out["3"]["inputs"]["seed"]
    assert isinstance(seed, int) and 0 <= seed < 2**53


def test_render_fixed_params_and_image_name():
    w = img2img()
    sm = scan(w).slot_map
    out = render(w, sm, positive="a", negative="b", params={"denoise": 0.5}, image_name="new.png")
    assert out["10"]["inputs"]["image"] == "new.png"
    assert out["3"]["inputs"]["denoise"] == 0.5
