"""Contingência SIMIL: leva para a pasta da OS o que os agentes já prepararam para a etapa 1 e a região.

    python3 exportar_agentes.py <pasta da OS ou pasta do mês> [--saida "<Gerador de modelo sisDEA>/simil/saida"]

Só LÊ simil/saida/S<nº>/payload_etapa1_*.json e regiao_sugerida.json (gerados pelos agentes) e grava, em cada OS,
um arquivo de nome próprio: "04 - Produtos/contingencia_agentes.json". Não altera nada dos agentes, não grava
simil_*.json, ficha.json, gravado.json nem .sda, e não liga nada sozinho. O botão "Ficha contingência" do dashboard
e o importador offline leem esse arquivo para preencher cadastro, matrícula, áreas averbadas e região.
"""
from __future__ import annotations

import argparse
import glob
import json
import os
import re
import sys

SAIDA_PADRAO = os.path.expanduser("~/Danthi/Gerador de modelo sisDEA/simil/saida")
NOME = "contingencia_agentes.json"


def eh_pasta_os(p: str) -> bool:
    return os.path.isfile(os.path.join(p, "simil_vistoria.json")) or bool(glob.glob(os.path.join(p, "04*")))


def exportar(pasta_os: str, saida: str) -> str:
    nome = os.path.basename(os.path.normpath(pasta_os))
    nr = nome.split("-")[0]
    if not re.match(r"^S\d+$", nr):
        return f"{nome}: nome de pasta não parece de OS (Sxxxx-...), pulei"
    orig = os.path.join(saida, nr)
    p1 = sorted(glob.glob(os.path.join(orig, "payload_etapa1_*.json")))
    reg = os.path.join(orig, "regiao_sugerida.json")
    pacote = {"os": nome, "origem": orig}
    for chave, arq in (("payload_etapa1", p1[0] if p1 else None), ("regiao_sugerida", reg if os.path.isfile(reg) else None)):
        if arq:
            with open(arq, encoding="utf-8") as f:
                pacote[chave] = json.load(f)
    # ponto confirmado pelo agente de modelos (no adjudicado, o do endereço): modelos/saida/modelos/S<nº>/ficha.json
    fm = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(saida))), "modelos", "saida", "modelos", nr, "ficha.json")
    if os.path.isfile(fm):
        try:
            with open(fm, encoding="utf-8") as f:
                c = json.load(f).get("coordenadas")
            if isinstance(c, list) and len(c) == 2:
                pacote["coordenadas"] = c
        except (OSError, ValueError):
            pass
    if len(pacote) == 2:
        return f"{nome}: os agentes ainda não geraram payload da etapa 1 nem região em {orig}"
    prod = (glob.glob(os.path.join(pasta_os, "04*")) or [None])[0]
    if not prod:
        return f"{nome}: sem a pasta '04 - Produtos'"
    destino = os.path.join(prod, NOME)
    with open(destino, "w", encoding="utf-8") as f:
        json.dump(pacote, f, ensure_ascii=False, indent=1)
    tem = [k for k in ("payload_etapa1", "regiao_sugerida", "coordenadas") if k in pacote]
    return f"{nome}: gravado {NOME} ({', '.join(tem)})"


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("pasta", help="pasta de uma OS ou de um mês (ex.: Laudos/2026-12)")
    ap.add_argument("--saida", default=SAIDA_PADRAO, help="pasta simil/saida dos agentes")
    a = ap.parse_args(argv)
    if not os.path.isdir(a.saida):
        sys.exit(f"Não achei a pasta dos agentes: {a.saida}. Informe com --saida.")
    pastas = [a.pasta] if eh_pasta_os(a.pasta) else sorted(p for p in glob.glob(os.path.join(a.pasta, "S*")) if os.path.isdir(p))
    if not pastas:
        sys.exit(f"Nenhuma pasta de OS em {a.pasta}.")
    for p in pastas:
        print(exportar(p, a.saida))


if __name__ == "__main__":
    main()
