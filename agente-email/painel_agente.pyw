# Janela de status do agente (Windows). Dê dois cliques para abrir; pode fechar sem afetar o agente.
import os
import subprocess
import sys
import tkinter as tk
from pathlib import Path

BASE = Path(__file__).resolve().parent
sys.path.insert(0, str(BASE))
os.chdir(BASE)
from agente_email.status import enviar_comando, ler_status, resumo_painel  # noqa: E402

CORES = {"verde": "#16a34a", "amarelo": "#ca8a04", "vermelho": "#dc2626", "cinza": "#6b7280"}
SAIDA = BASE / "saida"

raiz = tk.Tk()
raiz.title("Agente de e-mail · Danthi")
raiz.geometry("620x470")
raiz.configure(padx=14, pady=10)

topo = tk.Frame(raiz)
topo.pack(fill="x")
bola = tk.Canvas(topo, width=34, height=34, highlightthickness=0)
bola.pack(side="left")
circulo = bola.create_oval(3, 3, 31, 31, fill=CORES["cinza"], outline="")
titulo = tk.Label(topo, text="…", font=("Segoe UI", 18, "bold"))
titulo.pack(side="left", padx=10)
info = tk.Label(raiz, text="", justify="left", anchor="w", font=("Segoe UI", 10), wraplength=480)
info.pack(fill="x", pady=(8, 4))
tk.Label(raiz, text="Atividade recente", anchor="w", font=("Segoe UI", 9, "bold")).pack(fill="x")
lista = tk.Listbox(raiz, height=10, font=("Consolas", 9))
lista.pack(fill="both", expand=True, pady=(2, 8))


def comando(nome):
    enviar_comando(nome, SAIDA)
    raiz.after(1500, atualizar)


WINDOWS = os.name == "nt"
SEM_JANELA = 0x08000000 if WINDOWS else 0
ROTULO_MAC = "com.danthi.agente-email"


def abrir(caminho):
    if not Path(caminho).exists():
        return
    if WINDOWS:
        os.startfile(caminho)
    else:
        subprocess.Popen(["open", str(caminho)])


def ligar():
    """Liga o agente em segundo plano (sem terminal), se ainda não estiver online."""
    d = resumo_painel(ler_status(SAIDA))
    if not d["offline"]:
        info.config(text="O agente já está online.")
        return
    import shutil
    if not WINDOWS:
        plist = Path.home() / "Library" / "LaunchAgents" / f"{ROTULO_MAC}.plist"
        if plist.exists():                      # instalado como serviço: o macOS liga e mantém ligado
            subprocess.Popen(["launchctl", "kickstart", "-k", f"gui/{os.getuid()}/{ROTULO_MAC}"])
        else:
            venv = BASE / ".venv" / "bin" / "python"
            exe = venv if venv.exists() else Path(shutil.which("python3") or sys.executable)
            subprocess.Popen([str(exe), "-m", "agente_email", "--loop"], cwd=str(BASE), start_new_session=True,
                             stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        raiz.after(4000, atualizar)
        return
    achado = shutil.which("pythonw")          # o mesmo Python do terminal, onde os módulos foram instalados
    exe = Path(achado) if achado else Path(sys.executable).with_name("pythonw.exe")
    exe = exe if exe.exists() else Path(sys.executable)
    subprocess.Popen([str(exe), "-m", "agente_email", "--loop"], cwd=str(BASE), creationflags=SEM_JANELA | 0x00000008)
    raiz.after(4000, atualizar)


def parar():
    """Pede ao agente para encerrar (ele atende em até 5 s se estiver ocioso, ou ao fim do e-mail atual)."""
    enviar_comando("parar", SAIDA)
    raiz.after(1500, atualizar)


def forcar_parada():
    """Encerra só o processo do agente de e-mail (não toca nos outros agentes)."""
    if not WINDOWS:
        plist = Path.home() / "Library" / "LaunchAgents" / f"{ROTULO_MAC}.plist"
        if plist.exists():                      # serviço com KeepAlive: precisa tirar do launchd, senão ele religa
            subprocess.Popen(["launchctl", "bootout", f"gui/{os.getuid()}/{ROTULO_MAC}"])
        subprocess.Popen(["pkill", "-f", "agente_email"])
        raiz.after(3000, atualizar)
        return
    ps = ("Get-CimInstance Win32_Process -Filter \"Name='python.exe' or Name='pythonw.exe'\" | "
          "Where-Object { $_.CommandLine -like '*agente_email*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }")
    subprocess.Popen(["powershell", "-NoProfile", "-Command", ps], creationflags=SEM_JANELA)
    raiz.after(3000, atualizar)


botoes = tk.Frame(raiz)
botoes.pack(fill="x")
for texto, f in (("Pausar", lambda: comando("pausar")), ("Retomar", lambda: comando("retomar")),
                 ("Rodar agora", lambda: comando("rodar_agora")), ("Limpar alerta", lambda: comando("limpar_alerta"))):
    tk.Button(botoes, text=texto, command=f, width=12).pack(side="left", padx=2, pady=2)
botoes2 = tk.Frame(raiz)
botoes2.pack(fill="x")
for texto, f in (("Ligar agente", ligar), ("Parar agente", parar), ("Forçar parada", forcar_parada),
                 ("Abrir log", lambda: abrir(SAIDA / "agente.log")),
                 ("Pasta saida", lambda: abrir(SAIDA))):
    tk.Button(botoes2, text=texto, command=f, width=11).pack(side="left", padx=2, pady=2)


def atualizar():
    d = ler_status(SAIDA)
    r = resumo_painel(d)
    bola.itemconfig(circulo, fill=CORES.get(r["cor"], CORES["cinza"]))
    titulo.config(text=r["titulo"])
    info.config(text="\n".join(r["linhas"]))
    lista.delete(0, "end")
    for linha in reversed((d or {}).get("log", [])):
        lista.insert("end", linha)
    raiz.after(3000, atualizar)


atualizar()
raiz.mainloop()
