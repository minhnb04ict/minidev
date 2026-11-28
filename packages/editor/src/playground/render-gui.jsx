import React from 'react';
import GUI from '../containers/gui.jsx';

const searchParams = new URLSearchParams(location.search);
// MiniDev: cloud variables are off unless a server is given with ?cloud_host=.
// Children's projects should not connect to a third-party server by default.
const cloudHost = searchParams.get('cloud_host') || '';

const RenderGUI = props => (
    <GUI
        cloudHost={cloudHost}
        canUseCloud={!!cloudHost}
        hasCloudPermission={!!cloudHost}
        canSave={false}
        basePath={process.env.ROOT}
        canEditTitle
        enableCommunity
        {...props}
    />
);

export default RenderGUI;
