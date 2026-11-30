import copy
import random
from dataclasses import dataclass, field
from typing import Any

TEXT_CLASS = "CLIPTextEncode"
# TextEncode* nodes (Qwen-style encoders) carry the text in prompt/negative_prompt
# instead of CLIP's "text", so they count as text nodes too


def _is_text_node(class_type: object) -> bool:
    return class_type == TEXT_CLASS or (
        isinstance(class_type, str) and class_type.startswith("TextEncode")
    )


def _text_input_name(node: dict, role: str) -> str | None:
    # the input this node uses for the role's text; None when the node has no
    # separate place for it — leaving it alone beats clobbering "prompt"
    inputs = node.get("inputs") or {}
    if "text" in inputs:
        return "text"
    if "negative_prompt" in inputs:
        return "negative_prompt" if role == "negative" else "prompt"
    if role == "positive" and "prompt" in inputs:
        return "prompt"
    return None


IMAGE_CLASS = "LoadImage"
MASK_CLASS = "LoadImageMask"
SAMPLER_CLASSES = {"KSampler", "KSamplerAdvanced", "SamplerCustom", "SamplerCustomAdvanced"}
AUTO_PARAMS = {
    "seed": "int",
    "steps": "int",
    "cfg": "float",
    "denoise": "float",
    "sampler_name": "str",
    "scheduler": "str",
}


@dataclass
class Param:
    node: str
    input: str
    type: str
    default: Any = None


@dataclass
class SlotMap:
    positive: list[str] = field(default_factory=list)
    negative: list[str] = field(default_factory=list)
    image: str | None = None
    params: dict[str, Param] = field(default_factory=dict)


@dataclass
class ScanResult:
    slot_map: SlotMap
    candidates: list[str]
    inpaint_shaped: bool


def scan(api_json: dict) -> ScanResult:
    if not isinstance(api_json, dict):
        raise ValueError(
            "Workflow JSON must be an object (a mapping of node id → node) — "
            "Save (API format) exports are objects"
        )
    if "nodes" in api_json or "links" in api_json:
        raise ValueError(
            "Workflow looks like a UI export — use Save (API format) from ComfyUI"
        )
    for node_id, node in api_json.items():
        if not isinstance(node, dict):
            raise ValueError(
                f'Node "{node_id}" is not an object (got {type(node).__name__}) — '
                "this does not look like an API-format workflow"
            )
    positive: list[str] = []
    negative: list[str] = []
    image: str | None = None
    inpaint_shaped = False
    params: dict[str, Param] = {}
    candidates = [
        node_id for node_id, node in api_json.items()
        if _is_text_node(node.get("class_type"))
    ]
    for node_id, node in api_json.items():
        class_type = node.get("class_type")
        inputs = node.get("inputs") or {}
        if class_type == IMAGE_CLASS and image is None:
            image = node_id
        if class_type == MASK_CLASS:
            inpaint_shaped = True
        if class_type in SAMPLER_CLASSES:
            for link_key, bucket in (("positive", positive), ("negative", negative)):
                link = inputs.get(link_key)
                origin = link[0] if isinstance(link, list) and link else None
                if origin in api_json and _is_text_node(api_json[origin].get("class_type")):
                    if origin not in bucket:
                        bucket.append(origin)
            for name, ntype in AUTO_PARAMS.items():
                if name in inputs and name not in params:
                    params[name] = Param(node=node_id, input=name, type=ntype, default=inputs[name])
    return ScanResult(SlotMap(positive, negative, image, params), candidates, inpaint_shaped)


def resolve_param(param: Param, value: Any) -> Any:
    if param.input == "seed" and value is None:
        return random.randint(0, 2**53 - 1)
    return param.default if value is None else value


def render(
    api_json: dict,
    slot_map: SlotMap,
    *,
    positive: str,
    negative: str,
    params: dict[str, Any],
    image_name: str | None = None,
) -> dict:
    wf = copy.deepcopy(api_json)
    for role, node_ids, text in (
        ("positive", slot_map.positive, positive),
        ("negative", slot_map.negative, negative),
    ):
        for node_id in node_ids:
            input_name = _text_input_name(wf[node_id], role)
            if input_name is not None:
                wf[node_id]["inputs"][input_name] = text
    if slot_map.image and image_name is not None:
        wf[slot_map.image]["inputs"]["image"] = image_name
    for name, value in params.items():
        param = slot_map.params.get(name)
        if param:
            wf[param.node]["inputs"][param.input] = resolve_param(param, value)
    return wf
