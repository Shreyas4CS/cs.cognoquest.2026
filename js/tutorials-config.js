/* =====================================================================
   TUTORIALS PAGE · add your videos and PDF manuals here
   (only signed-in people can open the Tutorials page)

   VIDEOS: paste the link. These all work:
     YouTube       https://www.youtube.com/watch?v=XXXXXXXXXXX   or  https://youtu.be/XXXXXXXXXXX
     Vimeo         https://vimeo.com/123456789                  (unlisted: https://vimeo.com/123456789/abcdef1234)
     Google Drive  https://drive.google.com/file/d/FILE_ID/view  (share: "Anyone with the link")
     Your own file put it in the folder  docs/videos/  and write  'docs/videos/my-video.mp4'

   PDF MANUALS: put the PDF in the folder  docs/manuals/  and write  'docs/manuals/my-manual.pdf'

   cat   = the category it is shown under (use one of CQ_TUTORIAL_CATS below, or a new name)
   time  = video length, shown on the card (optional)
   thumb = a picture for the video card (optional; YouTube makes its own)
   subs  = a subtitle file (.vtt) for your own video files, shown as CC (optional)
   ===================================================================== */

window.CQ_TUTORIAL_CATS = [
  // name                  icon (from the site)   colour
  ['Getting started',      'i-flag',              '#F7941D'],
  ['Collect data & train', 'i-cam',               '#7048E8'],
  ['Vehicle setup',   'i-bt',                '#1C7ED6'],
  ['Coding',               'i-code',              '#0CA678'],
  ['Mission',              'i-trophy',            '#D6336C'],
  ['Guides',               'i-list',              '#C94A06'],
];

window.CQ_VIDEOS = [
  { cat:'Getting started', title:'Meet CognoQuest Studio: the full tour', link:'docs/videos/CognoQuest-Studio-Tour.webm', subs:'docs/videos/CognoQuest-Studio-Tour.vtt', thumb:'docs/videos/CognoQuest-Studio-Tour.jpg', time:'7:18', about:'A live tour: watch every part of the app being used, with an Indian English voice and subtitles (CC).' },
  { cat:'Getting started', title:'Test video', link:'https://vimeo.com/1234190827?fl=pl&fe=sh', about:'A test video from Vimeo.' },
  // { cat:'Getting started', title:'Welcome to CognoQuest Studio', link:'https://vimeo.com/123456789', time:'3:20', about:'What the website does, in 3 minutes.' },
  // { cat:'Collect data & train', title:'Take good photos', link:'https://youtu.be/XXXXXXXXXXX', time:'5:10', about:'Angles, light and how many photos.' },
  // { cat:'Coding', title:'Your first rule', link:'docs/videos/first-rule.mp4', time:'4:00', about:'if / else with a stop sign.' },
];

window.CQ_MANUALS = [
  { cat:'Guides', title:'How to use CognoQuest Studio', file:'docs/manuals/CognoQuest-User-Guide.pdf', pages:13, about:'Every step of the website with pictures: sign in, collect, vehicle setup, calibrate, rules, train and mission.' },
  { cat:'Coding', title:'CognoScript for kids', file:'docs/manuals/CognoScript-Kids-Guide.pdf', pages:24, about:'Every CognoScript word explained simply, with example codes to copy.' },
  // { cat:'Vehicle setup', title:'Wiring the vehicle', file:'docs/manuals/wiring.pdf', pages:6, about:'Motors, sensors and the ESP32 board.' },
];
