import { defineConfig } from 'vite';
import { resolve } from 'path';

export default defineConfig({
    build: {
        rollupOptions: {
            input: {
                main: resolve(__dirname, 'index.html'),
                drawing: resolve(__dirname, 'drawing.html'),
                admin: resolve(__dirname, 'admin.html')
            }
        }
    }
});
