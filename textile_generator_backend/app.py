"""Run the API (and, if built, the frontend) with the Waitress production server."""
import os

from dotenv import load_dotenv

load_dotenv()

from app import create_app  # noqa: E402

app = create_app()

if __name__ == '__main__':
    from waitress import serve
    host = os.getenv('HOST', '127.0.0.1')
    port = int(os.getenv('PORT', '8000'))
    print(f'Smart Textile running on http://{host}:{port}')
    serve(app, host=host, port=port, threads=8)
