'use strict';

// Compatibility expectations, independent of how the app writes the values.
// Keys are relative to HKEY_CURRENT_USER for native .NET/Win32 reads.
function expectedRegistration(executable) {
  const classes = 'Software\\Classes\\DexerionHTML';
  const client = 'Software\\Clients\\StartMenuInternet\\Dexerion';
  const capabilities = client + '\\Capabilities';
  const icon = '"' + executable + '",0';
  return [
    [classes, '', 'Dexerion HTML Document'],
    [classes + '\\DefaultIcon', '', icon],
    [classes + '\\shell\\open\\command', '', '"' + executable + '" "%1"'],
    [client, '', 'Dexerion'],
    [client + '\\DefaultIcon', '', icon],
    [client + '\\shell\\open\\command', '', '"' + executable + '"'],
    [capabilities, 'ApplicationName', 'Dexerion'],
    [capabilities, 'ApplicationDescription', 'Dexerion — standalone Chromium-based desktop web browser.'],
    [capabilities, 'ApplicationIcon', icon],
    [capabilities + '\\URLAssociations', 'http', 'DexerionHTML'],
    [capabilities + '\\URLAssociations', 'https', 'DexerionHTML'],
    [capabilities + '\\FileAssociations', '.htm', 'DexerionHTML'],
    [capabilities + '\\FileAssociations', '.html', 'DexerionHTML'],
    [capabilities + '\\FileAssociations', '.xhtml', 'DexerionHTML'],
    [capabilities + '\\StartMenu', 'StartMenuInternet', 'Dexerion'],
    ['Software\\RegisteredApplications', 'Dexerion', capabilities],
  ];
}

module.exports = { expectedRegistration };
