
import {VpLspExtenderCurlyBraces} from './lspextender_curlyBraces';
import {VpLspExtenderPython} from './lspextenderpython';
import {VpLspExtenderTypeScript} from './lspextendertypescript';
import {VpLspExtenderCpp} from './lspextendercpp';
import {VpLspExtenderProvider} from '../outlineproviderAPI/lspextenderprovider';
import { VpOutlineProvider } from '../outlineproviderAPI/outlineprovider';
import { VpOutlineProviderYaml } from './outlineprovideryaml';

//-----------------------------------------------------------------------------

/**
 * Register all providers this extension ships by defaul.
 **/
export function activate(vscode: any) // Hi bitch, just want to test
{
  // register pure `VPOutlineProvider`s
  {
    registerProvider(vscode, "yaml", new VpOutlineProviderYaml());
  }

  // register `VP LSP Extender`s
  {
    registerLspExtender (vscode, "Typescript", new VpLspExtenderTypeScript ("typescript"));
    registerLspExtender (vscode, "typescriptreact", new VpLspExtenderTypeScript ("typescriptreact"));
    registerLspExtender (vscode, "Dart",       new VpLspExtenderCurlyBraces ("dart"));
    registerLspExtender (vscode, "Cpp",        new VpLspExtenderCpp ("cpp"));
    registerLspExtender (vscode, "C",          new VpLspExtenderCpp ("c"));
    registerLspExtender (vscode, "Php",        new VpLspExtenderCurlyBraces ("Php"));
    registerLspExtender (vscode, "Javascript", new VpLspExtenderTypeScript ("javascript"));
    registerLspExtender (vscode, "Java",       new VpLspExtenderCurlyBraces ("java"));
    registerLspExtender (vscode, "Python",     new VpLspExtenderPython ());
    registerLspExtender (vscode, "magicpython", new VpLspExtenderPython ());
  }
}

//-----------------------------------------------------------------------------

async function registerProvider(vscode: any, language: string, provider: VpOutlineProvider){
  await vscode.commands.executeCommand('vp.registerOutlineProvider', language, provider );
}

//-----------------------------------------------------------------------------

async function registerLspExtender(vscode: any, language: string, provider: VpLspExtenderProvider){
  await vscode.commands.executeCommand('vp.registerLspExtenderProvider', language, provider );
}
//-----------------------------------------------------------------------------
