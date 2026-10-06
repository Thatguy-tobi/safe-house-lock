"""Fallback predictor, only needed if the ONNX export failed.

    pip install tensorflow pillow numpy
    python server/predict_server.py path/to/mobilenetv2_finetuned_v2.keras

The Next.js app uses this automatically when public/model/model.onnx is missing
(it still needs public/model/lock_config.json). Listens on http://localhost:8000.
"""
import base64
import io
import json
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np
from PIL import Image
import keras

if len(sys.argv) < 2:
    sys.exit('usage: python server/predict_server.py path/to/model.keras')
MODEL = keras.models.load_model(sys.argv[1])
SIZE = MODEL.input_shape[1]
print(f'Loaded {sys.argv[1]} (input {SIZE}x{SIZE})')


class Handler(BaseHTTPRequestHandler):
    def _send(self, code, payload):
        body = json.dumps(payload).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self._send(204, {})

    def do_GET(self):
        self._send(200, {'ok': True}) if self.path == '/health' else self._send(404, {'error': 'not found'})

    def do_POST(self):
        if self.path != '/predict':
            return self._send(404, {'error': 'not found'})
        data = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        img = Image.open(io.BytesIO(base64.b64decode(data['image'].split(',', 1)[1]))).convert('RGB').resize((SIZE, SIZE))
        probs = MODEL(np.asarray(img, dtype=np.float32)[None], training=False).numpy()[0]
        self._send(200, {'probs': probs.tolist()})

    def log_message(self, *args):
        pass


if __name__ == '__main__':
    print('Predict server on http://localhost:8000')
    ThreadingHTTPServer(('localhost', 8000), Handler).serve_forever()
