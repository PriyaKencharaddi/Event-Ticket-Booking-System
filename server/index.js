require('dotenv').config({ quiet: true });
const { createApp } = require('./app');
createApp().then(app => app.listen(process.env.PORT || 8000, () => console.log('API listening on port 8000')));
