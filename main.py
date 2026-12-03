import webview
import sys
import os

if getattr(sys, 'frozen', False):
    application_path = sys._MEIPASS
else:
    application_path = os.path.dirname(os.path.abspath(__file__))

webview.create_window('BizLens - Financial Intelligence', os.path.join(application_path, 'index.html'), width=1280, height=800)
webview.start()
