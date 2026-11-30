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


def qwen_txt2img():
    # shaped like a real Qwen-Image 2.1 template: one encode node feeds both
    # sampler sides, and its prompt input arrives as a link from a manager node
    return {
        "5": {"class_type": "TextEncodeQwenImage21",
              "inputs": {"prompt": ["20", 0], "negative_prompt": " ", "resolution": 1024,
                         "clip": ["3", 0]}},
        "20": {"class_type": "PromptManagerText",
               "inputs": {"text": "Cinematic demo prompt", "save_to_library": True}},
        "3": {"class_type": "CLIPLoader", "inputs": {"clip_name": "qwen.safetensors"}},
        "9": {"class_type": "EmptyLatentImage", "inputs": {"width": 1344, "height": 768, "batch_size": 1}},
        "14": {"class_type": "KSampler",
               "inputs": {"seed": 0, "steps": 8, "cfg": 1.0, "sampler_name": "euler", "scheduler": "simple",
                          "denoise": 1.0, "positive": ["5", 0], "negative": ["5", 1],
                          "latent_image": ["9", 0]}},
        "16": {"class_type": "SaveImage", "inputs": {"filename_prefix": "t", "images": ["15", 0]}},
    }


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


def test_scan_maps_qwen_encode_node_on_both_sampler_sides():
    r = scan(qwen_txt2img())
    assert r.slot_map.positive == ["5"]
    assert r.slot_map.negative == ["5"]
    assert "5" in r.candidates


def test_render_injects_qwen_prompt_and_negative_prompt():
    w = qwen_txt2img()
    sm = scan(w).slot_map
    out = render(w, sm, positive="MY POS", negative="MY NEG", params={})
    assert out["5"]["inputs"]["prompt"] == "MY POS"
    assert out["5"]["inputs"]["negative_prompt"] == "MY NEG"
    assert out["20"]["inputs"]["text"] == "Cinematic demo prompt"  # manager node untouched
    assert w["5"]["inputs"]["prompt"] == ["20", 0]  # source workflow not mutated


def test_render_skips_negative_for_prompt_only_encode_node():
    # TextEncodeQwenImageEdit has only "prompt": writing the negative text
    # there would clobber the positive, so it must be left alone
    w = qwen_txt2img()
    w["23"] = {"class_type": "TextEncodeQwenImageEdit",
               "inputs": {"prompt": "EDIT TEXT", "clip": ["3", 0]}}
    w["14"]["inputs"]["negative"] = ["23", 0]
    sm = scan(w).slot_map
    out = render(w, sm, positive="P", negative="N", params={})
    assert out["23"]["inputs"]["prompt"] == "EDIT TEXT"
    assert out["5"]["inputs"]["prompt"] == "P"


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
