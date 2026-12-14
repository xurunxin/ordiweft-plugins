import {chromium as engine} from 'playwright-core'
export const chromium={launch:opts=>engine.launch({...opts,executablePath:'/usr/bin/chromium',proxy:{server:'http://mt-egress:3128'},chromiumSandbox:true})}
