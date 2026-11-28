import sys
from PIL import Image

im = Image.open(sys.argv[1])
im.resize((432, 960)).save(sys.argv[2])
