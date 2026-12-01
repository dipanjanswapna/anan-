const fs = require('fs');
const path = require('path');
const postcss = require('postcss');
const cssnano = require('cssnano');

// Replicate what Next's CSS pipeline did: take the app CSS bundle that was
// being processed when cssnano threw "Expected an attribute." at line 4903.
// We don't have the fingerprinted file yet, so reconstruct the bundled app CSS
// from the source imports that Next resolves for the app shell.

// The failing CSS fingerprint 4fb2c845c4073d31.css is the app shell CSS bundle.
// Find the source entry by inspecting Next's build output staging, or else
// run a minimal postcss pass over globals.css + page inline styles to see if
// the same rule triggers.

const globals = fs.readFileSync('src/app/globals.css', 'utf8');

// Attempt to reproduce by running the same cssnano preset Next uses.
postcss([cssnano({ preset: 'default' })])
  .process(globals, { from: 'globals.css' })
  .then((result) => {
    fs.writeFileSync('/tmp/globals.min.css', result.css);
    console.log('globals.css ok through cssnano, len', result.css.length);
  })
  .catch((err) => {
    console.log('globals.css cssnano FAIL:', err.message);
    // Find which rule threw
    if (err.css) {
      fs.writeFileSync('/tmp/globals.before-min.css', err.css);
      const lines = err.css.split('\n');
      const targetLine = 4903;
      if (lines[targetLine - 1]) {
        console.log('offending line (in the bundle):', lines[targetLine - 1]);
        console.log('context:', lines.slice(targetLine - 3, targetLine + 2).join('\n'));
      }
    }
  });
