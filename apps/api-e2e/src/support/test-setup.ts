/* eslint-disable */
import axios from 'axios';

axios.defaults.baseURL = process.env.BASE_URL ?? `http://localhost:${process.env.PORT ?? '3000'}`;
