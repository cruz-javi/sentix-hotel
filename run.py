"""
Script lanzador directo para el servidor backend de Sentix-Hotel.
Permite iniciar la API en desarrollo con recarga en vivo de forma simplificada.
"""

import os

import uvicorn

if __name__ == "__main__":
    host_address = os.environ.get("SENTIX_HOST", "127.0.0.1")
    port_number = int(os.environ.get("SENTIX_PORT", "8000"))
    uvicorn.run("api.main:app", host=host_address, port=port_number, reload=True)
