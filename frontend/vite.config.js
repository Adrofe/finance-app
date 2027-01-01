import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
const BANKING = process.env.VITE_API_TARGET || 'http://localhost:8081';
const INVESTMENTS = process.env.VITE_INVESTMENTS_API_TARGET || 'http://localhost:8082';
const WEALTH = process.env.VITE_WEALTH_API_TARGET || 'http://localhost:8083';
const BUDGET = process.env.VITE_BUDGET_API_TARGET || 'http://localhost:8084';
/** Same as the status routes of the gateway. */
const status = (target) => ({ target, changeOrigin: true, rewrite: () => '/actuator/health' });
export default defineConfig({
    plugins: [react()],
    server: {
        port: Number(process.env.VITE_PORT || 5173),
        proxy: {
            '/v1/api/status/banking': status(BANKING),
            '/v1/api/status/investments': status(INVESTMENTS),
            '/v1/api/status/wealth': status(WEALTH),
            '/v1/api/status/budget': status(BUDGET),
            '/v1/api/wealth': {
                target: WEALTH,
                changeOrigin: true
            },
            '/v1/api/budget': {
                target: BUDGET,
                changeOrigin: true
            },
            '/v1/api/investments': {
                target: INVESTMENTS,
                changeOrigin: true
            },
            '/v1/api': {
                target: BANKING,
                changeOrigin: true
            }
        }
    }
});
