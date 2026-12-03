"""Interface única para LLM. O provedor vem de LLM_PROVIDER; sem ele, as funções ficam desligadas.

Usos permitidos: sugerir mapeamento, explicar em texto e converter busca em filtros. Nunca calcular preço.
"""
from __future__ import annotations

import json
import os
from typing import Protocol


class LLMIndisponivel(RuntimeError):
    """Sem provedor configurado, ou a resposta não pôde ser usada."""


class ProvedorLLM(Protocol):
    def responder(self, instrucoes: str, dados: dict, esquema: dict) -> dict: ...


class Anthropic:
    def __init__(self, modelo: str):
        import anthropic                       # dependência opcional: workers/requirements-llm.txt
        self._sdk, self._cliente, self._modelo = anthropic, anthropic.Anthropic(), modelo

    def responder(self, instrucoes: str, dados: dict, esquema: dict) -> dict:
        try:
            resposta = self._cliente.beta.messages.create(
                model=self._modelo, max_tokens=16000, system=instrucoes,
                messages=[{"role": "user", "content": json.dumps(dados, ensure_ascii=False)}],
                output_config={"effort": "low", "format": {"type": "json_schema", "schema": esquema}},
                betas=["server-side-fallback-2026-07-01"], fallbacks="default")
        except self._sdk.RateLimitError as erro:
            raise LLMIndisponivel("Limite de uso do provedor atingido.") from erro
        except self._sdk.APIStatusError as erro:
            raise LLMIndisponivel(f"O provedor respondeu {erro.status_code}.") from erro
        except self._sdk.APIConnectionError as erro:
            raise LLMIndisponivel("Sem conexão com o provedor.") from erro
        if resposta.stop_reason != "end_turn":
            raise LLMIndisponivel(f"Resposta interrompida ({resposta.stop_reason}).")
        texto = next((b.text for b in resposta.content if b.type == "text"), "")
        try:
            return json.loads(texto)
        except json.JSONDecodeError as erro:
            raise LLMIndisponivel("Resposta fora do formato pedido.") from erro


def provedor() -> ProvedorLLM:
    nome = os.getenv("LLM_PROVIDER", "").strip().lower()
    if not nome:
        raise LLMIndisponivel("LLM desligado: defina LLM_PROVIDER no .env.")
    if nome != "anthropic":
        raise LLMIndisponivel(f"Provedor desconhecido: {nome}.")
    return Anthropic(os.getenv("LLM_MODEL") or "claude-opus-5-5")
